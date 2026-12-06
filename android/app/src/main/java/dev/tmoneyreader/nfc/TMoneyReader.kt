package dev.tmoneyreader.nfc

import android.nfc.Tag
import android.nfc.tech.IsoDep
import dev.tmoneyreader.core.ApduExchange
import dev.tmoneyreader.core.CardDump
import dev.tmoneyreader.core.Ksx6924
import dev.tmoneyreader.core.data
import dev.tmoneyreader.core.sw
import dev.tmoneyreader.core.toHex
import java.io.IOException
import java.time.Instant

class NotTMoneyException(message: String) : Exception(message)

/**
 * Reads a KS X 6924 card. All commands are unauthenticated reads; nothing is written.
 * Blocking: call off the main thread (reader-mode callbacks already run on a binder thread).
 */
object TMoneyReader {
    private const val SW_OK = 0x9000
    private const val MAX_RECORDS = 50

    fun read(tag: Tag): CardDump {
        val iso = IsoDep.get(tag) ?: throw NotTMoneyException("This card doesn't speak ISO-DEP (ISO 14443-4).")
        iso.use {
            iso.connect()
            iso.timeout = 5000
            val log = mutableListOf<ApduExchange>()
            fun tx(label: String, cmd: ByteArray): ByteArray {
                val r = iso.transceive(cmd)
                log += ApduExchange(label, cmd.toHex(), r.toHex())
                return r
            }

            // 1. Find the purse application.
            var aid: String? = null
            var fci = ByteArray(0)
            for ((candidate, name) in Ksx6924.AIDS) {
                val r = tx("SELECT $name", Ksx6924.selectApdu(candidate))
                if (r.sw() == SW_OK) { aid = candidate; fci = r.data(); break }
            }
            if (aid == null) throw NotTMoneyException("No T-money / KS X 6924 application on this card.")

            // 2. Balance.
            val bal = tx("GET BALANCE", Ksx6924.GET_BALANCE)
            val balance = if (bal.sw() == SW_OK) bal.data().toHex() else null

            // 3. Transaction log: SFI 4, records 1..N until an error.
            val records = mutableListOf<String>()
            for (i in 1..MAX_RECORDS) {
                var r = tx("READ RECORD $i", Ksx6924.readRecordApdu(i))
                if (r.sw() shr 8 == 0x6C) r = tx("READ RECORD $i (Le=${r.sw() and 0xFF})", Ksx6924.readRecordApdu(i, le = r.sw() and 0xFF))
                if (r.sw() != SW_OK) break
                records += r.data().toHex()
            }

            // 4. Proprietary records, raw only. Some cards refuse these; that's fine.
            val extra = mutableListOf<String>()
            try {
                for (i in 0..0x0F) {
                    val r = tx("GET RECORD 90 78 %02X".format(i), Ksx6924.extraRecordApdu(i))
                    if (r.sw() != SW_OK) break
                    extra += r.data().toHex()
                }
            } catch (_: IOException) { /* card left the field during optional reads */ }

            return CardDump(
                scannedAt = Instant.now().toString(),
                platform = "android",
                uid = tag.id?.toHex(),
                aid = aid,
                fci = fci.toHex(),
                balance = balance,
                records = records,
                extraRecords = extra,
                apduLog = log,
            )
        }
    }
}
