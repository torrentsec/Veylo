package dev.tmoneyreader.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

// Uses the same SYNTHETIC sample as web/src/sample.ts, so both decoders agree.
class Ksx6924Test {
    private val fci =
        "6F3A8407D4100000030001B02F0011020810101234567890120000004321202301152033011401000007A120002A0007A12000010000000000000000"
    private val rec1 = "0100" + "000030A2" + "0000006C" + "00000578" + "00".repeat(12) + "20261205183214" + "00".repeat(13)
    private val topup = "0200" + "00003C28" + "0000006A" + "00002710" + "00".repeat(12) + "20261204201530" + "00".repeat(13)

    private fun dump(balance: String? = "000030A2") = CardDump(
        scannedAt = "2026-12-06T00:00:00Z", platform = "test", uid = null,
        aid = "D4100000030001", fci = fci, balance = balance,
        records = listOf(rec1, topup, "00".repeat(46)), extraRecords = emptyList(), apduLog = emptyList(),
    )

    @Test fun apdus() {
        assertEquals("00A4040007D410000003000100", Ksx6924.selectApdu("D4100000030001").toHex())
        assertEquals("00B2012400", Ksx6924.readRecordApdu(1).toHex())
        assertEquals("904C000004", Ksx6924.GET_BALANCE.toHex())
    }

    @Test fun decodesSample() {
        val c = Ksx6924.decode(dump())
        assertEquals(emptyList<String>(), c.warnings)
        assertEquals("T-money", c.issuer)
        assertEquals(12450L, c.balance)
        val p = c.purse
        assertNotNull(p)
        p!!
        assertEquals("1010123456789012", p.cardNumber)
        assertEquals("2023-01-15", p.issueDate)
        assertEquals("2033-01-14", p.expiryDate)
        assertEquals("Adult", p.userType)
        assertEquals(500000L, p.maxBalance)
        assertEquals(2, c.transactions.size)
        val t = c.transactions[0]
        assertEquals("Payment", t.typeLabel)
        assertEquals(1400L, t.amount)
        assertEquals(108L, t.sequence)
        assertEquals("2026-12-05T18:32:14+09:00", t.time)
        assertEquals("Top-up", c.transactions[1].typeLabel)
        assertEquals(10000L, c.transactions[1].amount)
    }

    @Test fun balanceFallback() {
        val c = Ksx6924.decode(dump(balance = null))
        assertEquals(12450L, c.balance)
        assertEquals(BalanceSource.LAST_TRANSACTION, c.balanceSource)
    }

    @Test fun badBcd() {
        assertNull("20261345000000".hexToBytes().bcdDateTime(0))
    }
}
