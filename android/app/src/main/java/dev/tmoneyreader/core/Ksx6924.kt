package dev.tmoneyreader.core

// KS X 6924 (T-money / Cashbee) decoder. Pure Kotlin, no Android imports, so it can be
// unit-tested on the JVM. Mirrors web/src/ksx6924.ts; layouts are in docs/PROTOCOL.md.

object Ksx6924 {
    val AIDS: LinkedHashMap<String, String> = linkedMapOf(
        "D4100000030001" to "T-money",
        "D4100000140001" to "Cashbee",
        "D4100000300001" to "Snapper",
    )
    const val DUMP_FORMAT = "tmoney-dump/1"
    const val TRANSACTION_SFI = 4

    val USER_CODES = mapOf(
        0x01 to "Adult", 0x02 to "Child", 0x03 to "Senior", 0x04 to "Youth",
        0x05 to "Disabled", 0x0F to "Test", 0xFF to "Inactive",
    )
    val TRANSACTION_TYPES = mapOf(0x01 to "Payment", 0x02 to "Top-up")

    // ---- APDUs ----
    fun selectApdu(aid: String): ByteArray {
        val a = aid.hexToBytes()
        return byteArrayOf(0x00, 0xA4.toByte(), 0x04, 0x00, a.size.toByte()) + a + byteArrayOf(0x00)
    }
    val GET_BALANCE: ByteArray = byteArrayOf(0x90.toByte(), 0x4C, 0x00, 0x00, 0x04)
    fun readRecordApdu(record: Int, sfi: Int = TRANSACTION_SFI, le: Int = 0): ByteArray =
        byteArrayOf(0x00, 0xB2.toByte(), record.toByte(), ((sfi shl 3) or 0x04).toByte(), le.toByte())
    fun extraRecordApdu(i: Int): ByteArray = byteArrayOf(0x90.toByte(), 0x78, i.toByte(), 0x00, 0x10)

    // ---- decoding ----
    fun parsePurseInfo(b: ByteArray): PurseInfo {
        require(b.size >= 39) { "Purse info is ${b.size} bytes, expected at least 39" }
        fun f(key: String, label: String, off: Int, len: Int, value: String) =
            Field(key, label, off, len, b.copyOfRange(off, off + len).toHex(), value)
        fun hexByte(o: Int) = "0x" + b.copyOfRange(o, o + 1).toHex()
        val cardNumber = b.bcdDigits(4, 8)
        val issue = b.bcdDate(17)
        val expiry = b.bcdDate(21)
        val userCode = b.u8(25)
        val userType = USER_CODES[userCode] ?: "Unknown (0x%02x)".format(userCode)
        val maxBalance = b.uintBE(27, 4)
        val fields = mutableListOf(
            f("cardType", "Card type", 0, 1, hexByte(0)),
            f("alg", "Algorithm", 1, 1, hexByte(1)),
            f("vk", "Key version", 2, 1, hexByte(2)),
            f("idCenter", "Issuer centre", 3, 1, hexByte(3)),
            f("csn", "Card number", 4, 8, cardNumber.chunked(4).joinToString(" ")),
            f("idtr", "Transaction id (IDTR)", 12, 5, b.bcdDigits(12, 5)),
            f("issueDate", "Issue date", 17, 4, issue ?: "—"),
            f("expiryDate", "Expiry date", 21, 4, expiry ?: "—"),
            f("userCode", "User type", 25, 1, userType),
            f("disRate", "Discount rate", 26, 1, b.u8(26).toString()),
            f("balMax", "Max balance", 27, 4, "%,d KRW".format(maxBalance)),
            f("bra", "Branch code", 31, 2, b.uintBE(31, 2).toString()),
            f("mmax", "Max payment", 33, 4, "%,d KRW".format(b.uintBE(33, 4))),
            f("tcode", "Telecom code", 37, 1, hexByte(37)),
            f("ccode", "Company code", 38, 1, hexByte(38)),
        )
        if (b.size > 39) fields += f("rfu", "Reserved", 39, b.size - 39, "—")
        return PurseInfo(cardNumber, issue, expiry, userCode, userType, maxBalance, fields)
    }

    fun parseTransaction(b: ByteArray, record: Int): Transaction? {
        if (b.size < 33) return null
        if (b.all { it == 0x00.toByte() } || b.all { it == 0xFF.toByte() }) return null
        val type = b.u8(0)
        return Transaction(
            record = record,
            type = type,
            typeLabel = TRANSACTION_TYPES[type] ?: "Unknown (0x%02x)".format(type),
            balanceAfter = b.uintBE(2, 4),
            sequence = b.uintBE(6, 4),
            amount = b.uintBE(10, 4),
            time = b.bcdDateTime(26),
            raw = b.toHex(),
        )
    }

    fun decode(d: CardDump): DecodedCard {
        val warnings = mutableListOf<String>()
        val aid = d.aid.uppercase()
        var tlv: List<Tlv> = emptyList()
        var purse: PurseInfo? = null
        try {
            tlv = Tlv.parse(d.fci.hexToBytes())
            val b0 = Tlv.find(tlv, 0xB0)
            if (b0 != null) purse = parsePurseInfo(b0.value)
            else warnings += "No purse info (tag B0) in the SELECT response."
        } catch (e: IllegalArgumentException) {
            warnings += "Could not parse SELECT response: ${e.message}"
        }
        val txs = d.records.mapIndexedNotNull { i, hex ->
            try { parseTransaction(hex.hexToBytes(), i + 1) } catch (e: IllegalArgumentException) {
                warnings += "Record ${i + 1}: ${e.message}"; null
            }
        }
        var balance: Long? = null
        var source = BalanceSource.NONE
        d.balance?.hexToBytes()?.let {
            if (it.size == 4) { balance = it.uintBE(0, 4); source = BalanceSource.CARD }
            else warnings += "Balance response is ${it.size} bytes, expected 4."
        }
        if (balance == null && txs.isNotEmpty()) {
            balance = txs.first().balanceAfter
            source = BalanceSource.LAST_TRANSACTION
            warnings += "The card did not answer GET BALANCE, so this balance comes from the latest transaction."
        }
        return DecodedCard(AIDS[aid] ?: "Unknown KS X 6924 issuer", aid, d.uid, balance, source, purse, tlv, txs, warnings)
    }
}

data class ApduExchange(val label: String, val command: String, val response: String)

data class CardDump(
    val format: String = Ksx6924.DUMP_FORMAT,
    val scannedAt: String,
    val platform: String,
    val uid: String?,
    val aid: String,
    val fci: String,
    val balance: String?,
    val records: List<String>,
    val extraRecords: List<String>,
    val apduLog: List<ApduExchange>,
)

data class Field(val key: String, val label: String, val offset: Int, val length: Int, val raw: String, val value: String)

data class PurseInfo(
    val cardNumber: String,
    val issueDate: String?,
    val expiryDate: String?,
    val userCode: Int,
    val userType: String,
    val maxBalance: Long,
    val fields: List<Field>,
)

data class Transaction(
    val record: Int,
    val type: Int,
    val typeLabel: String,
    val balanceAfter: Long,
    val sequence: Long,
    val amount: Long,
    /** ISO-8601 with +09:00, or null when the BCD time is invalid. */
    val time: String?,
    val raw: String,
)

enum class BalanceSource { CARD, LAST_TRANSACTION, NONE }

data class DecodedCard(
    val issuer: String,
    val aid: String,
    val uid: String?,
    val balance: Long?,
    val balanceSource: BalanceSource,
    val purse: PurseInfo?,
    val fciTlv: List<Tlv>,
    val transactions: List<Transaction>,
    val warnings: List<String>,
)

class Tlv(val tagHex: String, val tag: Int, val value: ByteArray, val children: List<Tlv>?) {
    companion object {
        fun parse(b: ByteArray): List<Tlv> {
            val out = mutableListOf<Tlv>()
            var i = 0
            while (i < b.size) {
                if (b[i] == 0x00.toByte() || b[i] == 0xFF.toByte()) { i++; continue }
                val start = i
                val constructed = b.u8(i) and 0x20 != 0
                var tag = b.u8(i++)
                if (tag and 0x1F == 0x1F) {
                    do {
                        require(i < b.size) { "Truncated TLV tag" }
                        tag = (tag shl 8) or b.u8(i)
                    } while (b.u8(i++) and 0x80 != 0)
                }
                val tagHex = b.copyOfRange(start, i).toHex()
                require(i < b.size) { "Truncated TLV length for tag $tagHex" }
                var len = b.u8(i++)
                if (len and 0x80 != 0) {
                    val n = len and 0x7F
                    require(n in 1..3 && i + n <= b.size) { "Bad TLV length for tag $tagHex" }
                    len = b.uintBE(i, n).toInt()
                    i += n
                }
                require(i + len <= b.size) { "TLV value for tag $tagHex overruns the data" }
                val value = b.copyOfRange(i, i + len)
                i += len
                val children = if (constructed) runCatching { parse(value) }.getOrNull() else null
                out += Tlv(tagHex, tag, value, children)
            }
            return out
        }

        fun find(list: List<Tlv>, tag: Int): Tlv? {
            for (t in list) {
                if (t.tag == tag) return t
                t.children?.let { c -> find(c, tag)?.let { return it } }
            }
            return null
        }
    }
}

// ---- byte helpers ----

fun String.hexToBytes(): ByteArray {
    val clean = filter { it.isLetterOrDigit() }
    require(clean.length % 2 == 0 && clean.all { it in '0'..'9' || it.lowercaseChar() in 'a'..'f' }) { "Invalid hex" }
    return ByteArray(clean.length / 2) { clean.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
}

fun ByteArray.toHex(): String = joinToString("") { "%02X".format(it) }

fun ByteArray.u8(i: Int): Int = this[i].toInt() and 0xFF

fun ByteArray.uintBE(off: Int, len: Int): Long {
    var v = 0L
    for (i in 0 until len) v = (v shl 8) or u8(off + i).toLong()
    return v
}

fun ByteArray.bcdDigits(off: Int, len: Int): String = copyOfRange(off, off + len).toHex()

fun ByteArray.bcdDate(off: Int): String? {
    val s = bcdDigits(off, 4)
    if (!s.all(Char::isDigit) || s.all { it == '0' }) return null
    val m = s.substring(4, 6).toInt(); val d = s.substring(6, 8).toInt()
    if (m !in 1..12 || d !in 1..31) return null
    return "${s.substring(0, 4)}-${s.substring(4, 6)}-${s.substring(6, 8)}"
}

fun ByteArray.bcdDateTime(off: Int): String? {
    val date = bcdDate(off) ?: return null
    val t = bcdDigits(off + 4, 3)
    if (!t.all(Char::isDigit)) return null
    val h = t.substring(0, 2).toInt(); val mi = t.substring(2, 4).toInt(); val s = t.substring(4, 6).toInt()
    if (h > 23 || mi > 59 || s > 59) return null
    return "${date}T${t.substring(0, 2)}:${t.substring(2, 4)}:${t.substring(4, 6)}+09:00"
}

/** Status word of an APDU response (last two bytes), or 0 if too short. */
fun ByteArray.sw(): Int = if (size < 2) 0 else (u8(size - 2) shl 8) or u8(size - 1)

fun ByteArray.data(): ByteArray = if (size < 2) ByteArray(0) else copyOfRange(0, size - 2)
