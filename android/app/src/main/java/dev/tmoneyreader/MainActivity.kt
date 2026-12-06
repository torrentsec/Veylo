package dev.tmoneyreader

import android.content.Intent
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.tmoneyreader.core.CardDump
import dev.tmoneyreader.core.Ksx6924
import dev.tmoneyreader.core.toJson
import dev.tmoneyreader.nfc.NotTMoneyException
import dev.tmoneyreader.nfc.TMoneyReader
import dev.tmoneyreader.ui.AppScreen
import dev.tmoneyreader.ui.ScanState
import dev.tmoneyreader.ui.TMoneyTheme
import java.io.IOException
import java.util.concurrent.Executors

class MainActivity : ComponentActivity(), NfcAdapter.ReaderCallback {
    private var nfc: NfcAdapter? = null
    private var state by mutableStateOf<ScanState>(ScanState.Waiting)
    private val worker = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        nfc = NfcAdapter.getDefaultAdapter(this)
        intent?.let(::handleLaunchIntent)
        setContent {
            TMoneyTheme {
                AppScreen(
                    state = state,
                    nfcAvailable = nfc != null,
                    nfcEnabled = nfc?.isEnabled == true,
                    onShare = ::share,
                    onReset = { state = ScanState.Waiting },
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Reader mode: we get the tag directly and the system doesn't show its own NFC UI.
        nfc?.enableReaderMode(
            this, this,
            NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK,
            Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 250) },
        )
    }

    override fun onPause() {
        super.onPause()
        nfc?.disableReaderMode(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleLaunchIntent(intent)
    }

    /** The app was opened by tapping a card (TECH_DISCOVERED). */
    private fun handleLaunchIntent(intent: Intent) {
        if (intent.action != NfcAdapter.ACTION_TECH_DISCOVERED) return
        val tag = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(NfcAdapter.EXTRA_TAG, Tag::class.java)
        else @Suppress("DEPRECATION") intent.getParcelableExtra(NfcAdapter.EXTRA_TAG)
        tag?.let { t -> worker.execute { onTagDiscovered(t) } }
    }

    override fun onTagDiscovered(tag: Tag) {
        runOnUiThread { state = ScanState.Reading }
        val next = try {
            val dump = TMoneyReader.read(tag)
            ScanState.Done(dump, Ksx6924.decode(dump))
        } catch (e: NotTMoneyException) {
            ScanState.Error(e.message ?: "Not a T-money card.")
        } catch (e: IOException) {
            ScanState.Error("The card moved away before the scan finished. Hold it still against the phone and try again.")
        } catch (e: Exception) {
            ScanState.Error("Couldn't read the card: ${e.message}")
        }
        runOnUiThread { state = next }
    }

    private fun share(dump: CardDump) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "application/json"
            putExtra(Intent.EXTRA_SUBJECT, "T-money scan ${dump.scannedAt}")
            putExtra(Intent.EXTRA_TEXT, dump.toJson())
        }
        startActivity(Intent.createChooser(send, "Export scan"))
    }

    override fun onDestroy() {
        worker.shutdown()
        super.onDestroy()
    }
}
