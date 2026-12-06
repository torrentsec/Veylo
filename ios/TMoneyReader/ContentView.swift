import SwiftUI

@main
struct TMoneyReaderApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

private let accent = Color(red: 0.91, green: 0.27, blue: 0.17)

func formatKRW(_ n: UInt64) -> String {
    let f = NumberFormatter()
    f.numberStyle = .currency
    f.currencyCode = "KRW"
    f.locale = Locale(identifier: "ko_KR")
    return f.string(from: NSNumber(value: n)) ?? "₩\(n)"
}

func formatTime(_ iso: String?) -> String {
    guard let iso, let d = ISO8601DateFormatter().date(from: iso) else { return "Unknown time" }
    return d.formatted(date: .abbreviated, time: .shortened)
}

struct ContentView: View {
    @StateObject private var reader = NFCReader()
    @State private var tab = 0

    var body: some View {
        NavigationStack {
            Group {
                switch reader.state {
                case .idle:
                    Prompt(text: "Tap Scan, then hold your T-money card near the top of your iPhone.")
                case .reading:
                    ProgressView("Reading… keep the card still").frame(maxHeight: .infinity)
                case .error(let msg):
                    Prompt(text: msg, isError: true)
                case .done(let dump, let card):
                    VStack(spacing: 0) {
                        Picker("View", selection: $tab) {
                            Text("Balance").tag(0)
                            Text("History (\(card.transactions.count))").tag(1)
                            Text("Advanced").tag(2)
                        }
                        .pickerStyle(.segmented)
                        .padding()
                        switch tab {
                        case 0: BalanceView(dump: dump, card: card)
                        case 1: HistoryView(txs: card.transactions)
                        default: AdvancedView(dump: dump, card: card)
                        }
                    }
                }
            }
            .navigationTitle("T-money Reader")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .bottomBar) {
                    Button { reader.scan() } label: {
                        Label("Scan card", systemImage: "wave.3.right").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(accent)
                    .disabled(!NFCReader.isAvailable)
                }
                if let url = exportURL {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        ShareLink(item: url) { Label("Export", systemImage: "square.and.arrow.up") }
                    }
                }
            }
        }
        .tint(accent)
    }

    private var exportURL: URL? {
        if case .done(let dump, _) = reader.state { return exportFile(dump) }
        return nil
    }

    /// Writes the dump to a temp .json file so it can be shared to the web app.
    private func exportFile(_ dump: CardDump) -> URL? {
        let name = "tmoney-\(dump.scannedAt.prefix(10)).json"
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        guard let data = try? dump.jsonData(), (try? data.write(to: url)) != nil else { return nil }
        return url
    }
}

private struct Prompt: View {
    let text: String
    var isError = false
    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: isError ? "exclamationmark.triangle" : "creditcard.and.123")
                .font(.system(size: 48)).foregroundStyle(isError ? .red : accent)
            Text(text).multilineTextAlignment(.center).foregroundStyle(isError ? .red : .primary)
        }
        .padding(32).frame(maxHeight: .infinity)
    }
}

private struct BalanceView: View {
    let dump: CardDump
    let card: DecodedCard
    var body: some View {
        List {
            ForEach(card.warnings, id: \.self) { Text($0).font(.footnote).foregroundStyle(.orange) }
            Section {
                VStack(alignment: .leading, spacing: 18) {
                    Text(card.issuer).bold()
                    Text(card.balance.map(formatKRW) ?? "—").font(.system(size: 40, weight: .bold)).monospacedDigit()
                    if card.balanceSource == .lastTransaction {
                        Text("from latest transaction").font(.caption).opacity(0.8)
                    }
                    Text(card.purse?.cardNumber.grouped4 ?? "Card number unavailable").font(.body.monospaced())
                }
                .foregroundStyle(.white)
                .padding(22)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(LinearGradient(colors: [accent, Color(red: 0.94, green: 0.54, blue: 0.14)],
                                           startPoint: .topLeading, endPoint: .bottomTrailing),
                            in: RoundedRectangle(cornerRadius: 16))
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            Section {
                LabeledContent("User type", value: card.purse?.userType ?? "—")
                LabeledContent("Issued", value: card.purse?.issueDate ?? "—")
                LabeledContent("Expires", value: card.purse?.expiryDate ?? "—")
                LabeledContent("Max balance", value: card.purse.map { formatKRW($0.maxBalance) } ?? "—")
                LabeledContent("Scanned", value: formatTime(dump.scannedAt))
            }
        }
    }
}

private struct HistoryView: View {
    let txs: [Transaction]
    var body: some View {
        if txs.isEmpty {
            Prompt(text: "The card returned no transaction records.")
        } else {
            List(txs) { t in
                let topup = t.type == 0x02
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(t.typeLabel).bold()
                        Text("\(formatTime(t.time)) · #\(t.sequence)").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 2) {
                        Text((topup ? "+" : "−") + formatKRW(t.amount)).bold().monospacedDigit()
                            .foregroundStyle(topup ? .green : .primary)
                        Text("Balance \(formatKRW(t.balanceAfter))").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
    }
}

private struct AdvancedView: View {
    let dump: CardDump
    let card: DecodedCard
    var body: some View {
        List {
            Section {
                LabeledContent("AID", value: card.aid).font(.caption.monospaced())
                if let uid = card.uid { LabeledContent("UID", value: uid).font(.caption.monospaced()) }
            }
            Section("Purse info (FCI tag B0)") {
                if let p = card.purse {
                    ForEach(p.fields, id: \.key) { f in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack { Text("[\(f.offset)] \(f.label)"); Spacer(); Text(f.value).bold() }.font(.subheadline)
                            Text(f.raw).font(.caption.monospaced()).foregroundStyle(.secondary)
                        }
                    }
                } else { Text("Not available.") }
            }
            Section("SELECT response TLV") { TLVView(nodes: card.fciTLV, depth: 0) }
            Section("Transaction records (SFI 4)") {
                ForEach(Array(dump.records.enumerated()), id: \.offset) { i, r in
                    DisclosureGroup("Record \(i + 1) (\(r.count / 2) bytes)") { HexDump(hex: r) }
                }
            }
            if !dump.extraRecords.isEmpty {
                Section("Proprietary records (90 78)") {
                    ForEach(Array(dump.extraRecords.enumerated()), id: \.offset) { i, r in
                        Text(String(format: "%02X  ", i) + r).font(.caption.monospaced())
                    }
                }
            }
            Section("APDU log") {
                ForEach(Array(dump.apduLog.enumerated()), id: \.offset) { _, x in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(x.label).font(.caption.bold())
                        Text("→ " + x.command.spacedHex)
                        Text("← " + x.response.spacedHex)
                    }
                    .font(.caption2.monospaced())
                    .textSelection(.enabled)
                }
            }
        }
    }
}

private struct TLVView: View {
    let nodes: [TLV]
    let depth: Int
    var body: some View {
        ForEach(nodes) { n in
            VStack(alignment: .leading, spacing: 2) {
                Text("\(n.tagHex)  len \(n.value.count)").font(.caption.monospaced().bold()).foregroundStyle(accent)
                if let c = n.children {
                    TLVView(nodes: c, depth: depth + 1)
                } else {
                    Text(n.value.hex.spacedHex).font(.caption2.monospaced()).textSelection(.enabled)
                }
            }
            .padding(.leading, CGFloat(depth * 12))
        }
    }
}

private struct HexDump: View {
    let hex: String
    var body: some View {
        let rows = stride(from: 0, to: hex.count, by: 32).map { i -> String in
            let s = hex.index(hex.startIndex, offsetBy: i)
            let e = hex.index(s, offsetBy: 32, limitedBy: hex.endIndex) ?? hex.endIndex
            return String(format: "%04x  ", i / 2) + String(hex[s..<e]).spacedHex
        }
        ScrollView(.horizontal) {
            Text(rows.joined(separator: "\n")).font(.caption2.monospaced()).textSelection(.enabled)
        }
    }
}
