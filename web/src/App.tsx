import { useEffect, useMemo, useState } from 'react';
import {
  bytesToHex, decodeDump, formatKrw, parseDumpJson,
  type CardDump, type DecodedCard, type Tlv, type Transaction,
} from './ksx6924';
import { sampleDump } from './sample';

type Tab = 'balance' | 'history' | 'advanced';
const STORAGE_KEY = 'tmoney-reader:last-dump';

export default function App() {
  const [dump, setDump] = useState<CardDump | null>(() => {
    try {
      const s = localStorage.getItem(STORAGE_KEY);
      return s ? parseDumpJson(s) : null;
    } catch { return null; }
  });
  const [tab, setTab] = useState<Tab>('balance');
  const [error, setError] = useState<string | null>(null);
  const card = useMemo(() => (dump ? decodeDump(dump) : null), [dump]);

  useEffect(() => {
    if (dump) localStorage.setItem(STORAGE_KEY, JSON.stringify(dump));
    else localStorage.removeItem(STORAGE_KEY);
  }, [dump]);

  const load = (text: string) => {
    try { setDump(parseDumpJson(text)); setError(null); setTab('balance'); }
    catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="page">
      <header className="top">
        <div>
          <h1>T-money Reader</h1>
          <p className="muted">Balance, history and raw data from a KS X 6924 transit card scan.</p>
        </div>
        {dump && <button className="ghost" onClick={() => setDump(null)}>Clear</button>}
      </header>

      {!card ? (
        <Importer onLoad={load} error={error} />
      ) : (
        <>
          <nav className="tabs" role="tablist">
            {(['balance', 'history', 'advanced'] as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {t === 'balance' ? 'Balance' : t === 'history' ? `History (${card.transactions.length})` : 'Advanced'}
              </button>
            ))}
          </nav>
          {card.warnings.length > 0 && (
            <ul className="warn">{card.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          )}
          {tab === 'balance' && <BalancePane card={card} dump={dump!} />}
          {tab === 'history' && <HistoryPane txs={card.transactions} />}
          {tab === 'advanced' && <AdvancedPane card={card} dump={dump!} />}
        </>
      )}
    </div>
  );
}

function Importer({ onLoad, error }: { onLoad: (t: string) => void; error: string | null }) {
  const [text, setText] = useState('');
  const [drag, setDrag] = useState(false);
  const readFile = (f?: File) => f && f.text().then(onLoad);
  return (
    <section className="importer">
      <div className="callout">
        <strong>Why there’s no “Scan” button here:</strong> browsers’ Web NFC only reads NDEF tags.
        It can’t send the ISO 7816 commands a T-money chip needs. Scan the card with the
        <b> Android</b> or <b>iOS</b> app, tap <i>Export</i>, then open the JSON file here.
      </div>
      <label
        className={`drop ${drag ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); readFile(e.dataTransfer.files[0]); }}
      >
        <input type="file" accept=".json,application/json" hidden onChange={(e) => readFile(e.target.files?.[0])} />
        <span className="big">Drop a scan file here</span>
        <span className="muted">or click to choose a <code>tmoney-dump/1</code> .json file</span>
      </label>
      <textarea
        placeholder="…or paste the exported JSON"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
      />
      <div className="row">
        <button disabled={!text.trim()} onClick={() => onLoad(text)}>Decode</button>
        <button className="ghost" onClick={() => onLoad(JSON.stringify(sampleDump()))}>Load sample data</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function BalancePane({ card, dump }: { card: DecodedCard; dump: CardDump }) {
  const p = card.purse;
  return (
    <section>
      <div className="card">
        <div className="card-top">
          <span className="issuer">{card.issuer}</span>
          {dump.platform === 'sample' && <span className="pill">Sample data</span>}
        </div>
        <div className="balance">{card.balance === null ? '—' : formatKrw(card.balance)}</div>
        <div className="cardno">{p ? p.cardNumber.replace(/(.{4})(?=.)/g, '$1 ') : 'Card number unavailable'}</div>
      </div>
      <dl className="facts">
        <Fact k="User type" v={p?.userType} />
        <Fact k="Issued" v={p?.issueDate} />
        <Fact k="Expires" v={p?.expiryDate} />
        <Fact k="Max balance" v={p ? formatKrw(p.maxBalance) : undefined} />
        <Fact k="Scanned" v={dump.scannedAt ? new Date(dump.scannedAt).toLocaleString() : undefined} />
        <Fact k="Scanned with" v={dump.platform} />
      </dl>
    </section>
  );
}

function Fact({ k, v }: { k: string; v?: string | null }) {
  return <div><dt>{k}</dt><dd>{v ?? '—'}</dd></div>;
}

function HistoryPane({ txs }: { txs: Transaction[] }) {
  if (txs.length === 0) return <p className="muted pad">The card returned no transaction records.</p>;
  return (
    <ul className="txs">
      {txs.map((t) => {
        const topup = t.type === 0x02;
        return (
          <li key={t.record}>
            <div>
              <div className="tx-type">{t.typeLabel}</div>
              <div className="muted small">
                {t.time ? new Date(t.time).toLocaleString() : 'Unknown time'} · #{t.sequence}
              </div>
            </div>
            <div className="right">
              <div className={topup ? 'amt plus' : 'amt'}>{topup ? '+' : '−'}{formatKrw(t.amount)}</div>
              <div className="muted small">Balance {formatKrw(t.balanceAfter)}</div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function AdvancedPane({ card, dump }: { card: DecodedCard; dump: CardDump }) {
  const download = () => {
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tmoney-${dump.scannedAt?.slice(0, 10) ?? 'scan'}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <section className="adv">
      <div className="row">
        <span className="muted">AID <code>{card.aid}</code>{card.uid && <> · UID <code>{card.uid}</code></>}</span>
        <button className="ghost" onClick={download}>Download JSON</button>
      </div>

      <h2>Purse info (FCI tag B0)</h2>
      {card.purse ? (
        <table>
          <thead><tr><th>Offset</th><th>Field</th><th>Raw</th><th>Decoded</th></tr></thead>
          <tbody>
            {card.purse.fields.map((f) => (
              <tr key={f.key}><td>{f.offset}</td><td>{f.label}</td><td><code>{f.raw}</code></td><td>{f.value}</td></tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">Not available.</p>}

      <h2>SELECT response TLV</h2>
      <TlvTree nodes={card.fciTlv} />

      <h2>Transaction records (SFI 4)</h2>
      {dump.records.length === 0 && <p className="muted">None.</p>}
      {dump.records.map((r, i) => (
        <details key={i}>
          <summary>Record {i + 1} <span className="muted">({r.length / 2} bytes)</span></summary>
          <HexDump hex={r} />
          <p className="muted small">
            [0] type · [2..5] balance after · [6..9] sequence · [10..13] amount · [26..32] time (BCD)
          </p>
        </details>
      ))}

      {dump.extraRecords && dump.extraRecords.length > 0 && (
        <>
          <h2>Proprietary records (90 78)</h2>
          {dump.extraRecords.map((r, i) => (
            <div key={i} className="extra"><span className="muted">{i.toString(16).toUpperCase().padStart(2, '0')}</span> <code>{r}</code></div>
          ))}
        </>
      )}

      <h2>APDU log</h2>
      {(dump.apduLog ?? []).length === 0 ? <p className="muted">Not recorded.</p> : (
        <ol className="apdu">
          {dump.apduLog!.map((x, i) => (
            <li key={i}>
              <div className="small"><b>{x.label}</b></div>
              <div><span className="dir">→</span><code>{spaced(x.command)}</code></div>
              <div><span className="dir">←</span><code>{spaced(x.response)}</code></div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function TlvTree({ nodes }: { nodes: Tlv[] }) {
  if (nodes.length === 0) return <p className="muted">Empty.</p>;
  return (
    <ul className="tlv">
      {nodes.map((n, i) => (
        <li key={i}>
          <code className="tag">{n.tagHex}</code> <span className="muted">len {n.value.length}</span>
          {n.children ? <TlvTree nodes={n.children} /> : <div><code className="wrap">{bytesToHex(n.value, ' ')}</code></div>}
        </li>
      ))}
    </ul>
  );
}

function HexDump({ hex }: { hex: string }) {
  const rows: string[] = [];
  for (let i = 0; i < hex.length; i += 32) rows.push(hex.slice(i, i + 32));
  return (
    <pre className="hexdump">
      {rows.map((r, i) => `${(i * 16).toString(16).padStart(4, '0')}  ${spaced(r)}`).join('\n')}
    </pre>
  );
}

const spaced = (hex: string) => hex.replace(/(..)(?=.)/g, '$1 ');
