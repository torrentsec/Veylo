import XCTest
@testable import TMoneyReader

// Same SYNTHETIC sample as web/src/sample.ts and the Android tests.
final class KSX6924Tests: XCTestCase {
    let fci = "6F3A8407D4100000030001B02F0011020810101234567890120000004321202301152033011401000007A120002A0007A12000010000000000000000"
    let rec1 = "0100000030A20000006C000005780000000000000000000000002026120518321400000000000000000000000000"
    let topup = "020000003C280000006A000027100000000000000000000000002026120420153000000000000000000000000000"

    func dump(balance: String? = "000030A2") -> CardDump {
        CardDump(scannedAt: "2026-12-06T00:00:00Z", uid: nil, aid: "D4100000030001", fci: fci, balance: balance,
                 records: [rec1, topup, String(repeating: "00", count: 46)], extraRecords: [], apduLog: [])
    }

    func testAPDUs() {
        XCTAssertEqual(KSX6924.selectAPDU("D4100000030001").hex, "00A4040007D410000003000100")
        XCTAssertEqual(KSX6924.readRecordAPDU(1).hex, "00B2012400")
    }

    func testDecodesSample() throws {
        let c = KSX6924.decode(dump())
        XCTAssertEqual(c.warnings, [])
        XCTAssertEqual(c.issuer, "T-money")
        XCTAssertEqual(c.balance, 12450)
        let p = try XCTUnwrap(c.purse)
        XCTAssertEqual(p.cardNumber, "1010123456789012")
        XCTAssertEqual(p.issueDate, "2023-01-15")
        XCTAssertEqual(p.expiryDate, "2033-01-14")
        XCTAssertEqual(p.userType, "Adult")
        XCTAssertEqual(p.maxBalance, 500000)
        XCTAssertEqual(c.transactions.count, 2)
        XCTAssertEqual(c.transactions[0].amount, 1400)
        XCTAssertEqual(c.transactions[0].time, "2026-12-05T18:32:14+09:00")
        XCTAssertEqual(c.transactions[1].typeLabel, "Top-up")
    }

    func testBalanceFallback() {
        let c = KSX6924.decode(dump(balance: nil))
        XCTAssertEqual(c.balance, 12450)
        XCTAssertEqual(c.balanceSource, .lastTransaction)
    }

    func testJSONRoundTrip() throws {
        let data = try dump().jsonData()
        let back = try JSONDecoder().decode(CardDump.self, from: data)
        XCTAssertEqual(back.format, "tmoney-dump/1")
        XCTAssertEqual(back.records.count, 3)
    }
}
