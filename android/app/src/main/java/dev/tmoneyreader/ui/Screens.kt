package dev.tmoneyreader.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.tmoneyreader.core.BalanceSource
import dev.tmoneyreader.core.CardDump
import dev.tmoneyreader.core.DecodedCard
import dev.tmoneyreader.core.Tlv
import dev.tmoneyreader.core.Transaction
import dev.tmoneyreader.core.toHex
import java.text.NumberFormat
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Currency
import java.util.Locale

sealed interface ScanState {
    data object Waiting : ScanState
    data object Reading : ScanState
    data class Done(val dump: CardDump, val card: DecodedCard) : ScanState
    data class Error(val message: String) : ScanState
}

private val Accent = Color(0xFFE8452C)

@Composable
fun TMoneyTheme(content: @Composable () -> Unit) {
    val scheme = if (isSystemInDarkTheme()) darkColorScheme(primary = Accent) else lightColorScheme(primary = Accent)
    MaterialTheme(colorScheme = scheme, content = content)
}

private val krw: NumberFormat = NumberFormat.getCurrencyInstance(Locale.KOREA).apply { currency = Currency.getInstance("KRW") }
fun formatKrw(n: Long): String = krw.format(n)

private fun formatTime(iso: String?): String = iso?.let {
    runCatching { OffsetDateTime.parse(it).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM)) }.getOrNull()
} ?: "Unknown time"

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppScreen(
    state: ScanState,
    nfcAvailable: Boolean,
    nfcEnabled: Boolean,
    onShare: (CardDump) -> Unit,
    onReset: () -> Unit,
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("T-money Reader") },
                actions = {
                    if (state is ScanState.Done) TextButton(onClick = { onShare(state.dump) }) { Text("Export") }
                },
            )
        },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
            when {
                !nfcAvailable -> Message("This phone has no NFC reader.")
                !nfcEnabled -> Message("NFC is turned off. Turn it on in Settings, then come back.")
                state is ScanState.Waiting -> Message("Hold your T-money card against the back of the phone.")
                state is ScanState.Reading -> Column(Modifier.fillMaxSize(), Arrangement.Center, Alignment.CenterHorizontally) {
                    CircularProgressIndicator(); Spacer(Modifier.height(16.dp)); Text("Reading… keep the card still")
                }
                state is ScanState.Error -> Column(Modifier.fillMaxSize().padding(24.dp), Arrangement.Center, Alignment.CenterHorizontally) {
                    Text(state.message, color = MaterialTheme.colorScheme.error)
                    Spacer(Modifier.height(16.dp))
                    OutlinedButton(onClick = onReset) { Text("Try again") }
                }
                state is ScanState.Done -> Results(state.dump, state.card)
            }
        }
    }
}

@Composable
private fun Message(text: String) {
    Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
        Text(text, style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
private fun Results(dump: CardDump, card: DecodedCard) {
    var tab by remember { mutableIntStateOf(0) }
    Column {
        TabRow(selectedTabIndex = tab) {
            listOf("Balance", "History (${card.transactions.size})", "Advanced").forEachIndexed { i, t ->
                Tab(selected = tab == i, onClick = { tab = i }, text = { Text(t) })
            }
        }
        when (tab) {
            0 -> BalancePane(dump, card)
            1 -> HistoryPane(card.transactions)
            else -> AdvancedPane(dump, card)
        }
    }
}

@Composable
private fun BalancePane(dump: CardDump, card: DecodedCard) {
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        card.warnings.forEach { w -> item { Text(w, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) } }
        item {
            Column(
                Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(Accent, Color(0xFFF08A24))), RoundedCornerShape(16.dp))
                    .padding(22.dp),
            ) {
                Text(card.issuer, color = Color.White, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(20.dp))
                Text(card.balance?.let(::formatKrw) ?: "—", color = Color.White, fontSize = 40.sp, fontWeight = FontWeight.Bold)
                if (card.balanceSource == BalanceSource.LAST_TRANSACTION) Text("from latest transaction", color = Color.White.copy(alpha = .8f), fontSize = 12.sp)
                Spacer(Modifier.height(20.dp))
                Text(card.purse?.cardNumber?.chunked(4)?.joinToString(" ") ?: "Card number unavailable", color = Color.White, fontFamily = FontFamily.Monospace)
            }
        }
        val p = card.purse
        item { Fact("User type", p?.userType) }
        item { Fact("Issued", p?.issueDate) }
        item { Fact("Expires", p?.expiryDate) }
        item { Fact("Max balance", p?.maxBalance?.let(::formatKrw)) }
        item { Fact("Scanned", formatTime(dump.scannedAt.replace("Z", "+00:00"))) }
    }
}

@Composable
private fun Fact(k: String, v: String?) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(k, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(v ?: "—", fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun HistoryPane(txs: List<Transaction>) {
    if (txs.isEmpty()) { Message("The card returned no transaction records."); return }
    LazyColumn {
        items(txs, key = { it.record }) { t ->
            val topup = t.type == 0x02
            ListItem(
                headlineContent = { Text(t.typeLabel, fontWeight = FontWeight.SemiBold) },
                supportingContent = { Text("${formatTime(t.time)} · #${t.sequence}") },
                trailingContent = {
                    Column(horizontalAlignment = Alignment.End) {
                        Text((if (topup) "+" else "−") + formatKrw(t.amount), fontWeight = FontWeight.Bold,
                            color = if (topup) Color(0xFF13804A) else MaterialTheme.colorScheme.onSurface)
                        Text("Balance ${formatKrw(t.balanceAfter)}", style = MaterialTheme.typography.bodySmall)
                    }
                },
            )
            HorizontalDivider()
        }
    }
}

@Composable
private fun AdvancedPane(dump: CardDump, card: DecodedCard) {
    val mono = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace)
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        item { Text("AID ${card.aid}" + (card.uid?.let { " · UID $it" } ?: ""), style = mono) }
        item { Section("Purse info (FCI tag B0)") }
        card.purse?.fields?.let { fields ->
            items(fields) { f ->
                Column {
                    Text("[${f.offset}] ${f.label}: ${f.value}", style = MaterialTheme.typography.bodyMedium)
                    Text(f.raw, style = mono, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        } ?: item { Text("Not available.") }
        item { Section("SELECT response TLV") }
        item { TlvView(card.fciTlv, 0) }
        item { Section("Transaction records (SFI 4)") }
        items(dump.records.size) { i -> Expandable("Record ${i + 1} (${dump.records[i].length / 2} bytes)") { HexDump(dump.records[i]) } }
        if (dump.extraRecords.isNotEmpty()) {
            item { Section("Proprietary records (90 78)") }
            items(dump.extraRecords.size) { i -> Text("%02X  %s".format(i, dump.extraRecords[i]), style = mono) }
        }
        item { Section("APDU log") }
        items(dump.apduLog) { x ->
            Column(Modifier.padding(vertical = 4.dp)) {
                Text(x.label, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodySmall)
                Text("→ " + x.command.spaced(), style = mono)
                Text("← " + x.response.spaced(), style = mono)
            }
        }
    }
}

@Composable
private fun Section(t: String) = Text(t, style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 16.dp))

@Composable
private fun Expandable(title: String, content: @Composable () -> Unit) {
    var open by remember { mutableStateOf(false) }
    Column {
        Text((if (open) "▾ " else "▸ ") + title, Modifier.fillMaxWidth().clickable { open = !open }.padding(vertical = 6.dp))
        if (open) content()
    }
}

@Composable
private fun HexDump(hex: String) {
    val text = hex.chunked(32).mapIndexed { i, r -> "%04x  %s".format(i * 16, r.spaced()) }.joinToString("\n")
    Text(text, Modifier.horizontalScroll(rememberScrollState()), style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace))
}

@Composable
private fun TlvView(nodes: List<Tlv>, depth: Int) {
    Column(Modifier.padding(start = (depth * 12).dp)) {
        nodes.forEach { n ->
            Text("${n.tagHex}  len ${n.value.size}", fontWeight = FontWeight.Bold, color = Accent, style = MaterialTheme.typography.bodySmall)
            n.children?.let { TlvView(it, depth + 1) }
                ?: Text(n.value.toHex().spaced(), style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace))
        }
    }
}

private fun String.spaced() = chunked(2).joinToString(" ")
