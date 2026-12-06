import CoreNFC
import Foundation

enum ScanState {
    case idle
    case reading
    case done(CardDump, DecodedCard)
    case error(String)
}

/// Reads a KS X 6924 card through Core NFC. All commands are unauthenticated reads.
final class NFCReader: NSObject, ObservableObject, NFCTagReaderSessionDelegate {
    @Published private(set) var state: ScanState = .idle
    private var session: NFCTagReaderSession?
    private let maxRecords: UInt8 = 50

    static var isAvailable: Bool { NFCTagReaderSession.readingAvailable }

    func scan() {
        guard Self.isAvailable else {
            state = .error("This iPhone can't read NFC cards.")
            return
        }
        session = NFCTagReaderSession(pollingOption: [.iso14443], delegate: self, queue: nil)
        session?.alertMessage = "Hold your T-money card near the top of your iPhone."
        session?.begin()
    }

    private func publish(_ s: ScanState) {
        DispatchQueue.main.async { self.state = s }
    }

    // MARK: NFCTagReaderSessionDelegate

    func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

    func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
        self.session = nil
        if let e = error as? NFCReaderError,
           e.code == .readerSessionInvalidationErrorUserCanceled
            || e.code == .readerSessionInvalidationErrorFirstNDEFTagRead {
            // User cancelled, or we called invalidate() after a successful read.
            DispatchQueue.main.async { if case .reading = self.state { self.state = .idle } }
            return
        }
        publish(.error(error.localizedDescription))
    }

    func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
        guard let first = tags.first, case let .iso7816(tag) = first else {
            session.invalidate(errorMessage: "This isn't a T-money card.")
            return
        }
        publish(.reading)
        Task {
            do {
                try await session.connect(to: first)
                let dump = try await read(tag)
                session.alertMessage = "Done"
                session.invalidate()
                publish(.done(dump, KSX6924.decode(dump)))
            } catch let e as ReadError {
                session.invalidate(errorMessage: e.message)
                publish(.error(e.message))
            } catch {
                session.invalidate(errorMessage: "Keep the card still and try again.")
                publish(.error("The card moved away before the scan finished. Hold it still and try again."))
            }
        }
    }

    // MARK: Reading

    struct ReadError: Error { let message: String }

    private func read(_ tag: NFCISO7816Tag) async throws -> CardDump {
        var log: [ApduExchange] = []

        func tx(_ label: String, _ cmd: [UInt8]) async throws -> (data: [UInt8], sw: UInt16) {
            guard let apdu = NFCISO7816APDU(data: Data(cmd)) else { throw ReadError(message: "Bad APDU \(cmd.hex)") }
            let (data, sw1, sw2) = try await tag.sendCommand(apdu: apdu)
            let bytes = [UInt8](data)
            log.append(ApduExchange(label: label, command: cmd.hex, response: (bytes + [sw1, sw2]).hex))
            return (bytes, UInt16(sw1) << 8 | UInt16(sw2))
        }

        // 1. Select the purse application.
        var aid: String?
        var fci: [UInt8] = []
        for (candidate, name) in KSX6924.aids {
            let r = try await tx("SELECT \(name)", KSX6924.selectAPDU(candidate))
            if r.sw == 0x9000 { aid = candidate; fci = r.data; break }
        }
        guard let aid else { throw ReadError(message: "No T-money / KS X 6924 application on this card.") }

        // 2. Balance.
        let bal = try await tx("GET BALANCE", KSX6924.getBalanceAPDU)
        let balance = bal.sw == 0x9000 ? bal.data.hex : nil

        // 3. Transaction log: SFI 4, records 1..N until an error.
        var records: [String] = []
        for i in 1...maxRecords {
            var r = try await tx("READ RECORD \(i)", KSX6924.readRecordAPDU(i))
            if r.sw >> 8 == 0x6C {
                let le = UInt8(r.sw & 0xFF)
                r = try await tx("READ RECORD \(i) (Le=\(le))", KSX6924.readRecordAPDU(i, le: le))
            }
            if r.sw != 0x9000 { break }
            records.append(r.data.hex)
        }

        // 4. Proprietary records, raw only. Some cards refuse these; that's fine.
        var extra: [String] = []
        for i in UInt8(0)...0x0F {
            guard let r = try? await tx(String(format: "GET RECORD 90 78 %02X", i), KSX6924.extraRecordAPDU(i)),
                  r.sw == 0x9000 else { break }
            extra.append(r.data.hex)
        }

        return CardDump(
            scannedAt: ISO8601DateFormatter().string(from: Date()),
            uid: [UInt8](tag.identifier).hex,
            aid: aid,
            fci: fci.hex,
            balance: balance,
            records: records,
            extraRecords: extra,
            apduLog: log
        )
    }
}
