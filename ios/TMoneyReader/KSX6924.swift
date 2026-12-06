import Foundation

// KS X 6924 (T-money / Cashbee) decoder. Foundation only, no Core NFC, so it unit-tests
// anywhere. Mirrors web/src/ksx6924.ts; layouts are in docs/PROTOCOL.md.

enum KSX6924 {
    /// Ordered: T-money first. Must match the Info.plist select-identifiers.
    static let aids: [(aid: String, name: String)] = [
        ("D4100000030001", "T-money"),
        ("D4100000140001", "Cashbee"),
        ("D4100000300001", "Snapper"),
    ]
    static let dumpFormat = "tmoney-dump/1"
    static let transactionSFI: UInt8 = 4

    static let userCodes: [UInt8: String] = [
        0x01: "Adult", 0x02: "Child", 0x03: "Senior", 0x04: "Youth",
        0x05: "Disabled", 0x0F: "Test", 0xFF: "Inactive",
    ]
    static let transactionTypes: [UInt8: String] = [0x01: "Payment", 0x02: "Top-up"]

    // MARK: APDUs

    static func selectAPDU(_ aid: String) -> [UInt8] {
        let a = [UInt8](hex: aid) ?? []
        return [0x00, 0xA4, 0x04, 0x00, UInt8(a.count)] + a + [0x00]
    }
    static let getBalanceAPDU: [UInt8] = [0x90, 0x4C, 0x00, 0x00, 0x04]
    static func readRecordAPDU(_ record: UInt8, sfi: UInt8 = transactionSFI, le: UInt8 = 0) -> [UInt8] {
        [0x00, 0xB2, record, (sfi << 3) | 0x04, le]
    }
    static func extraRecordAPDU(_ i: UInt8) -> [UInt8] { [0x90, 0x78, i, 0x00, 0x10] }

    // MARK: Decoding

    static func parsePurseInfo(_ b: [UInt8]) throws -> PurseInfo {
        guard b.count >= 39 else { throw DecodeError("Purse info is \(b.count) bytes, expected at least 39") }
        func f(_ key: String, _ label: String, _ off: Int, _ len: Int, _ value: String) -> Field {
            Field(key: key, label: label, offset: off, length: len, raw: Array(b[off..<off + len]).hex, value: value)
        }
        func hexByte(_ o: Int) -> String { "0x" + [b[o]].hex }
        let cardNumber = b.bcdDigits(4, 8)
        let issue = b.bcdDate(17)
        let expiry = b.bcdDate(21)
        let userCode = b[25]
        let userType = userCodes[userCode] ?? String(format: "Unknown (0x%02x)", userCode)
        let maxBalance = b.uintBE(27, 4)
        var fields = [
            f("cardType", "Card type", 0, 1, hexByte(0)),
            f("alg", "Algorithm", 1, 1, hexByte(1)),
            f("vk", "Key version", 2, 1, hexByte(2)),
            f("idCenter", "Issuer centre", 3, 1, hexByte(3)),
            f("csn", "Card number", 4, 8, cardNumber.grouped4),
            f("idtr", "Transaction id (IDTR)", 12, 5, b.bcdDigits(12, 5)),
            f("issueDate", "Issue date", 17, 4, issue ?? "—"),
            f("expiryDate", "Expiry date", 21, 4, expiry ?? "—"),
            f("userCode", "User type", 25, 1, userType),
            f("disRate", "Discount rate", 26, 1, String(b[26])),
            f("balMax", "Max balance", 27, 4, "\(maxBalance) KRW"),
            f("bra", "Branch code", 31, 2, String(b.uintBE(31, 2))),
            f("mmax", "Max payment", 33, 4, "\(b.uintBE(33, 4)) KRW"),
            f("tcode", "Telecom code", 37, 1, hexByte(37)),
            f("ccode", "Company code", 38, 1, hexByte(38)),
        ]
        if b.count > 39 { fields.append(f("rfu", "Reserved", 39, b.count - 39, "—")) }
        return PurseInfo(cardNumber: cardNumber, issueDate: issue, expiryDate: expiry, userCode: userCode,
                         userType: userType, maxBalance: maxBalance, fields: fields)
    }

    static func parseTransaction(_ b: [UInt8], record: Int) -> Transaction? {
        guard b.count >= 33 else { return nil }
        if b.allSatisfy({ $0 == 0x00 }) || b.allSatisfy({ $0 == 0xFF }) { return nil }
        let type = b[0]
        return Transaction(
            record: record,
            type: type,
            typeLabel: transactionTypes[type] ?? String(format: "Unknown (0x%02x)", type),
            balanceAfter: b.uintBE(2, 4),
            sequence: b.uintBE(6, 4),
            amount: b.uintBE(10, 4),
            time: b.bcdDateTime(26),
            raw: b.hex
        )
    }

    static func decode(_ d: CardDump) -> DecodedCard {
        var warnings: [String] = []
        let aid = d.aid.uppercased()
        var tlv: [TLV] = []
        var purse: PurseInfo?
        do {
            tlv = try TLV.parse([UInt8](hex: d.fci) ?? [])
            if let b0 = TLV.find(tlv, tag: 0xB0) { purse = try parsePurseInfo(b0.value) }
            else { warnings.append("No purse info (tag B0) in the SELECT response.") }
        } catch {
            warnings.append("Could not parse SELECT response: \(error)")
        }
        var txs: [Transaction] = []
        for (i, hex) in d.records.enumerated() {
            if let b = [UInt8](hex: hex), let t = parseTransaction(b, record: i + 1) { txs.append(t) }
        }
        var balance: UInt64?
        var source = BalanceSource.none
        if let hex = d.balance, let b = [UInt8](hex: hex) {
            if b.count == 4 { balance = b.uintBE(0, 4); source = .card }
            else { warnings.append("Balance response is \(b.count) bytes, expected 4.") }
        }
        if balance == nil, let first = txs.first {
            balance = first.balanceAfter
            source = .lastTransaction
            warnings.append("The card did not answer GET BALANCE, so this balance comes from the latest transaction.")
        }
        let issuer = aids.first(where: { $0.aid == aid })?.name ?? "Unknown KS X 6924 issuer"
        return DecodedCard(issuer: issuer, aid: aid, uid: d.uid, balance: balance, balanceSource: source,
                           purse: purse, fciTLV: tlv, transactions: txs, warnings: warnings)
    }
}

// MARK: Model

struct ApduExchange: Codable, Hashable {
    var label: String
    var command: String
    var response: String
}

/// Shared `tmoney-dump/1` export format (see docs/PROTOCOL.md).
struct CardDump: Codable {
    var format = KSX6924.dumpFormat
    var scannedAt: String
    var platform = "ios"
    var uid: String?
    var aid: String
    var fci: String
    var balance: String?
    var records: [String]
    var extraRecords: [String]
    var apduLog: [ApduExchange]

    func jsonData() throws -> Data {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        return try enc.encode(self)
    }
}

struct Field: Hashable {
    let key, label: String
    let offset, length: Int
    let raw, value: String
}

struct PurseInfo {
    let cardNumber: String
    let issueDate, expiryDate: String?
    let userCode: UInt8
    let userType: String
    let maxBalance: UInt64
    let fields: [Field]
}

struct Transaction: Identifiable, Hashable {
    var id: Int { record }
    let record: Int
    let type: UInt8
    let typeLabel: String
    let balanceAfter, sequence, amount: UInt64
    /// ISO-8601 with +09:00, or nil when the BCD time is invalid.
    let time: String?
    let raw: String
}

enum BalanceSource { case card, lastTransaction, none }

struct DecodedCard {
    let issuer, aid: String
    let uid: String?
    let balance: UInt64?
    let balanceSource: BalanceSource
    let purse: PurseInfo?
    let fciTLV: [TLV]
    let transactions: [Transaction]
    let warnings: [String]
}

struct DecodeError: Error, CustomStringConvertible {
    let description: String
    init(_ d: String) { description = d }
}

struct TLV: Identifiable {
    let id = UUID()
    let tagHex: String
    let tag: UInt32
    let value: [UInt8]
    let children: [TLV]?

    static func parse(_ b: [UInt8]) throws -> [TLV] {
        var out: [TLV] = []
        var i = 0
        while i < b.count {
            if b[i] == 0x00 || b[i] == 0xFF { i += 1; continue }
            let start = i
            let constructed = b[i] & 0x20 != 0
            var tag = UInt32(b[i]); i += 1
            if tag & 0x1F == 0x1F {
                var more = true
                while more {
                    guard i < b.count else { throw DecodeError("Truncated TLV tag") }
                    tag = (tag << 8) | UInt32(b[i])
                    more = b[i] & 0x80 != 0
                    i += 1
                }
            }
            let tagHex = Array(b[start..<i]).hex
            guard i < b.count else { throw DecodeError("Truncated TLV length for tag \(tagHex)") }
            var len = Int(b[i]); i += 1
            if len & 0x80 != 0 {
                let n = len & 0x7F
                guard (1...3).contains(n), i + n <= b.count else { throw DecodeError("Bad TLV length for tag \(tagHex)") }
                len = Int(b.uintBE(i, n)); i += n
            }
            guard i + len <= b.count else { throw DecodeError("TLV value for tag \(tagHex) overruns the data") }
            let value = Array(b[i..<i + len]); i += len
            let children: [TLV]? = constructed ? (try? parse(value)) : nil
            out.append(TLV(tagHex: tagHex, tag: tag, value: value, children: children))
        }
        return out
    }

    static func find(_ list: [TLV], tag: UInt32) -> TLV? {
        for t in list {
            if t.tag == tag { return t }
            if let c = t.children, let f = find(c, tag: tag) { return f }
        }
        return nil
    }
}

// MARK: Byte helpers

extension Array where Element == UInt8 {
    init?(hex: String) {
        let clean = hex.filter { !$0.isWhitespace }
        guard clean.count % 2 == 0 else { return nil }
        var out: [UInt8] = []
        out.reserveCapacity(clean.count / 2)
        var idx = clean.startIndex
        while idx < clean.endIndex {
            let next = clean.index(idx, offsetBy: 2)
            guard let v = UInt8(clean[idx..<next], radix: 16) else { return nil }
            out.append(v)
            idx = next
        }
        self = out
    }

    var hex: String { map { String(format: "%02X", $0) }.joined() }

    func uintBE(_ off: Int, _ len: Int) -> UInt64 {
        var v: UInt64 = 0
        for i in 0..<len { v = (v << 8) | UInt64(self[off + i]) }
        return v
    }

    func bcdDigits(_ off: Int, _ len: Int) -> String { Array(self[off..<off + len]).hex }

    func bcdDate(_ off: Int) -> String? {
        let s = bcdDigits(off, 4)
        guard s.allSatisfy(\.isNumber), s != "00000000" else { return nil }
        let c = Array(s)
        guard let m = Int(String(c[4...5])), let d = Int(String(c[6...7])), (1...12).contains(m), (1...31).contains(d) else { return nil }
        return "\(String(c[0...3]))-\(String(c[4...5]))-\(String(c[6...7]))"
    }

    func bcdDateTime(_ off: Int) -> String? {
        guard let date = bcdDate(off) else { return nil }
        let t = Array(bcdDigits(off + 4, 3))
        guard t.allSatisfy(\.isNumber),
              let h = Int(String(t[0...1])), let mi = Int(String(t[2...3])), let s = Int(String(t[4...5])),
              h <= 23, mi <= 59, s <= 59 else { return nil }
        return "\(date)T\(String(t[0...1])):\(String(t[2...3])):\(String(t[4...5]))+09:00"
    }
}

extension String {
    var grouped4: String {
        stride(from: 0, to: count, by: 4).map { i -> String in
            let s = index(startIndex, offsetBy: i)
            return String(self[s..<(index(s, offsetBy: 4, limitedBy: endIndex) ?? endIndex)])
        }.joined(separator: " ")
    }
    var spacedHex: String {
        stride(from: 0, to: count, by: 2).map { i -> String in
            let s = index(startIndex, offsetBy: i)
            return String(self[s..<(index(s, offsetBy: 2, limitedBy: endIndex) ?? endIndex)])
        }.joined(separator: " ")
    }
}
