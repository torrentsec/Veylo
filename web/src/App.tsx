import { useEffect, useMemo, useState } from 'react';
import {
  bytesToHex, CARD_TIME_ZONE, decodeDump, parseDumpJson,
  type CardDump, type DecodedCard, type Tlv,
} from './ksx6924';
import {
  dataStatus, formatCardTime, formatDate, formatLastUpdated, formatMoney, sourceLabel,
  STATUS_LABEL, type DataStatus,
} from './format';
import { Logo } from './Logo';
import { sampleDump } from './sample';

type Tab = 'overview' | 'activity' | 'raw';
const STORAGE_KEY = 'veylo:last-dump';

export default function App() {
  const [dump, setDump] = useState<CardDump | null>(() => {
    try {
      const s = localStorage.getItem(STORAGE_KEY);
      return s ? parseDumpJson(s) : null;
    } catch { return null; }
  });
  const [tab, setTab] = useState<Tab>('overview');
  const [error, setError] = useState<string | null>(null);
  const card = useMemo(() => (dump ? decodeDump(dump) : null), [dump]);

  useEffect(() => {
    if (dump) localStorage.setItem(STORAGE_KEY, JSON.stringify(dump));
    else localStorage.removeItem(STORAGE_KEY);
  }, [dump]);

  const load = (text: string) => {
    try { setDump(parseDumpJson(text)); setError(null); setTab('overview'); }
    catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="shell">
      <header className="topbar">
        <Logo />
        {dump && <button className="btn secondary" onClick={() => setDump(null)}>Open another scan</button>}
      </header>

      <main className="page">
        {!card || !dump ? <Welcome onLoad={load} error={error} /> : (
          <>
            <div className="tabs" role="tablist" aria-label="Card information">
              {([
                ['overview', 'Overview'],
                ['activity', `Activity (${card.transactions.length})`],
                ['raw', 'Raw data'],
              ] as [Tab, string][]).map(([t, label]) => (
                <button key={t} role="tab" aria-selected={tab === t} className="tab" onClick={() => setTab(t)}>
                  {label}
                </button>
              ))}
            </div>
            {card.warnings.length > 0 && (
              <div className="notice warning" role="status">
                <ul>{card.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
              </div>
            )}
            <div role="tabpanel">
              {tab === 'overview' && <Overview card={card} dump={dump} />}
              {tab === 'activity' && <Activity card={card} />}
              {tab === 'raw' && <RawData card={card} dump={dump} />}
            </div>
          </>
        )}
      </main>

      <footer className="footer">
        <p>
          Card compatibility and available information vary by transport system and card technology.
          Veylo is not affiliated with T&#8209;money or any transport operator.
        </p>
      </footer>
    </div>
  );
}

// ---------- Welcome / open a scan ----------

function Welcome({ onLoad, error }: { onLoad: (t: string) => void; error: string | null }) {
  const [text, setText] = useState('');
  const [drag, setDrag] = useState(false);
  const readFile = (f?: File) => f && f.text().then(onLoad);
  return (
    <section className="welcome">
      <p className="eyebrow">Your mobility, connected.</p>
      <h1 className="display">Move freely. Know more.</h1>
      <p className="lead">See your transport card’s available balance and transactions in one place.</p>

      <div className="panel">
        <label
          className={`drop ${drag ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); readFile(e.dataTransfer.files[0]); }}
        >
          <input type="file" accept=".json,application/json" className="visually-hidden"
            onChange={(e) => readFile(e.target.files?.[0])} />
          <span className="drop-title">Open a scan file</span>
          <span className="muted">Drop it here, or choose a file exported from the Veylo app.</span>
        </label>

        <details className="paste">
          <summary>Paste scan data instead</summary>
          <label className="visually-hidden" htmlFor="paste">Scan data</label>
          <textarea id="paste" rows={5} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Paste the contents of a scan file" />
          <button className="btn primary" disabled={!text.trim()} onClick={() => onLoad(text)}>View card</button>
        </details>

        {error && <p className="notice error" role="alert">{error}</p>}

        <div className="actions">
          <button className="btn secondary" onClick={() => onLoad(JSON.stringify(sampleDump()))}>
            Explore example data
          </button>
        </div>
      </div>

      <div className="explainers">
        <div>
          <h2 className="h3">Scan your card</h2>
          <p>Browsers can’t read transport cards directly. Scanning happens in the Veylo app for
            Android and iOS, which is in development. The app exports a scan file you can open here.</p>
        </div>
        <div>
          <h2 className="h3">Your information stays with you</h2>
          <p>Scan files are processed in your browser and are never uploaded. The last opened
            scan is kept on this device until you open another one.</p>
        </div>
      </div>
    </section>
  );
}

// ---------- Overview ----------

function StatusBadge({ status }: { status: DataStatus }) {
  return <span className={`badge ${status}`}><span className="dot" aria-hidden="true" />{STATUS_LABEL[status]}</span>;
}

function Overview({ card, dump }: { card: DecodedCard; dump: CardDump }) {
  const p = card.purse;
  const status = dataStatus(dump.scannedAt, dump.platform);
  const money = (n: number) => formatMoney(n, card.currency, card.minorUnits);
  return (
    <section className="overview">
      <div className="balance-panel">
        <div className="row">
          <div>
            <p className="card-name">{card.issuer}</p>
            <p className="card-sub">Transport card</p>
          </div>
          <StatusBadge status={status} />
        </div>
        <p className="caption-on-dark">Available balance</p>
        <p className="numeric-hero">{card.balance === null ? '—' : money(card.balance)}</p>
        {card.balanceSource === 'last-transaction' && (
          <p className="caption-on-dark">From the latest transaction</p>
        )}
        <dl className="provenance">
          <div><dt>Last updated</dt><dd>{dump.scannedAt ? formatLastUpdated(dump.scannedAt) : 'Unknown'}</dd></div>
          <div><dt>Source</dt><dd>{sourceLabel(dump.platform)}</dd></div>
        </dl>
      </div>

      <h2 className="h3 section-title">Card details</h2>
      <dl className="details">
        <Detail k="Card number" v={p ? p.cardNumber.replace(/(.{4})(?=.)/g, '$1 ') : null} mono />
        <Detail k="Passenger type" v={p?.userType} />
        <Detail k="Issued" v={p ? formatDate(p.issueDate) : null} />
        <Detail k="Expires" v={p ? formatDate(p.expiryDate) : null} />
        <Detail k="Maximum balance" v={p ? money(p.maxBalance) : null} />
      </dl>
    </section>
  );
}

function Detail({ k, v, mono }: { k: string; v?: string | null; mono?: boolean }) {
  return <div className="detail"><dt>{k}</dt><dd className={mono ? 'mono' : undefined}>{v ?? '—'}</dd></div>;
}

// ---------- Activity ----------

function Activity({ card }: { card: DecodedCard }) {
  const money = (n: number) => formatMoney(n, card.currency, card.minorUnits);
  if (card.transactions.length === 0) {
    return <p className="empty">No transactions were recorded on this card.</p>;
  }
  return (
    <section>
      <p className="muted section-intro">
        Transactions recorded on the card, most recent first. Times are shown in the card’s local time.
      </p>
      <ul className="transactions">
        {card.transactions.map((t) => {
          const credit = t.type === 0x02;
          return (
            <li key={t.record} className="transaction">
              <div>
                <p className="tx-title">{t.typeLabel}</p>
                <p className="muted small">{formatCardTime(t.time, CARD_TIME_ZONE)}</p>
              </div>
              <div className="tx-amounts">
                <p className={`tx-amount ${credit ? 'credit' : ''}`}>
                  <span className="visually-hidden">{credit ? 'Added ' : 'Spent '}</span>
                  {credit ? '+' : '−'}{money(t.amount)}
                </p>
                <p className="muted small">Balance after {money(t.balanceAfter)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------- Raw data ----------

function RawData({ card, dump }: { card: DecodedCard; dump: CardDump }) {
  const download = () => {
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `veylo-scan-${dump.scannedAt?.slice(0, 10) ?? 'card'}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <section className="raw">
      <div className="row wrap">
        <p className="muted small">
          Application <code>{card.aid}</code>{card.uid && <> · Chip ID <code>{card.uid}</code></>}
        </p>
        <button className="btn secondary" onClick={download}>Download scan file</button>
      </div>

      <h2 className="h3 section-title">Card details (tag B0)</h2>
      {card.purse ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Offset</th><th>Field</th><th>Raw</th><th>Decoded</th></tr></thead>
            <tbody>
              {card.purse.fields.map((f) => (
                <tr key={f.key}><td className="num">{f.offset}</td><td>{f.label}</td><td><code>{f.raw}</code></td><td>{f.value}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">Not available.</p>}

      <h2 className="h3 section-title">Application response (TLV)</h2>
      <TlvTree nodes={card.fciTlv} />

      <h2 className="h3 section-title">Transaction records</h2>
      {dump.records.length === 0 && <p className="muted">None.</p>}
      {dump.records.map((r, i) => (
        <details key={i} className="record">
          <summary>Record {i + 1} <span className="muted">· {r.length / 2} bytes</span></summary>
          <HexDump hex={r} />
          <p className="muted small">
            Bytes 0 type · 2–5 balance after · 6–9 sequence · 10–13 amount · 26–32 time (BCD)
          </p>
        </details>
      ))}

      {dump.extraRecords && dump.extraRecords.length > 0 && (
        <>
          <h2 className="h3 section-title">Additional records (90 78)</h2>
          {dump.extraRecords.map((r, i) => (
            <p key={i} className="mono small"><span className="muted">{i.toString(16).toUpperCase().padStart(2, '0')}</span> {r}</p>
          ))}
        </>
      )}

      <h2 className="h3 section-title">Command log</h2>
      {(dump.apduLog ?? []).length === 0 ? <p className="muted">Not recorded.</p> : (
        <ol className="apdu">
          {dump.apduLog!.map((x, i) => (
            <li key={i}>
              <p className="small strong">{x.label}</p>
              <p className="mono small"><span className="dir" aria-label="Sent">→</span>{spaced(x.command)}</p>
              <p className="mono small"><span className="dir" aria-label="Received">←</span>{spaced(x.response)}</p>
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
          <code className="tag">{n.tagHex}</code> <span className="muted small">length {n.value.length}</span>
          {n.children ? <TlvTree nodes={n.children} /> : <p className="mono small wrap">{bytesToHex(n.value, ' ')}</p>}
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
