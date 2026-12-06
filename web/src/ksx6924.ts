// KS X 6924 (T-money / Cashbee) decoder. See docs/PROTOCOL.md.
// Pure functions only: shared by the UI and the tests.

export const KSX6924_AIDS: Record<string, string> = {
  D4100000030001: 'T-money',
  D4100000140001: 'Cashbee',
  D4100000300001: 'Snapper',
};

/** Money on the card is stored in minor units; divide by `minorUnits` for display. */
export const ISSUER_CURRENCY: Record<string, { currency: string; minorUnits: number }> = {
  D4100000030001: { currency: 'KRW', minorUnits: 1 },
  D4100000140001: { currency: 'KRW', minorUnits: 1 },
  D4100000300001: { currency: 'NZD', minorUnits: 100 },
};

/** Transaction times on KS X 6924 cards are local Korean time. */
export const CARD_TIME_ZONE = 'Asia/Seoul';

export const DUMP_FORMAT = 'tmoney-dump/1';

export interface ApduExchange {
  label: string;
  command: string;
  response: string;
}

export interface CardDump {
  format: string;
  scannedAt?: string;
  platform?: string;
  uid?: string;
  aid: string;
  fci: string;
  balance?: string;
  records: string[];
  extraRecords?: string[];
  apduLog?: ApduExchange[];
}

// ---------- byte helpers ----------

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  if (clean.length % 2 !== 0) throw new Error('Hex string has an odd number of digits');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

export function bytesToHex(b: Uint8Array, sep = ''): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(sep);
}

export function uintBE(b: Uint8Array, off: number, len: number): number {
  let v = 0;
  for (let i = 0; i < len; i++) v = v * 256 + b[off + i];
  return v;
}

/** BCD bytes as their hex digits (e.g. 0x20 0x26 → "2026"). */
export function bcdDigits(b: Uint8Array, off: number, len: number): string {
  return bytesToHex(b.subarray(off, off + len));
}

function isDigits(s: string) {
  return /^[0-9]+$/.test(s);
}

/** 4-byte BCD YYYYMMDD → "YYYY-MM-DD", or null when empty/invalid. */
export function bcdDate(b: Uint8Array, off: number): string | null {
  const s = bcdDigits(b, off, 4);
  if (!isDigits(s) || /^0+$/.test(s)) return null;
  const m = +s.slice(4, 6), d = +s.slice(6, 8);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

/** 7-byte BCD YYYYMMDDhhmmss → "YYYY-MM-DDThh:mm:ss+09:00" (KST), or null. */
export function bcdDateTime(b: Uint8Array, off: number): string | null {
  const date = bcdDate(b, off);
  if (!date) return null;
  const t = bcdDigits(b, off + 4, 3);
  if (!isDigits(t) || +t.slice(0, 2) > 23 || +t.slice(2, 4) > 59 || +t.slice(4, 6) > 59) return null;
  return `${date}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}+09:00`;
}

export function splitStatus(resp: Uint8Array): { data: Uint8Array; sw: number } {
  if (resp.length < 2) return { data: new Uint8Array(), sw: 0 };
  return { data: resp.subarray(0, resp.length - 2), sw: uintBE(resp, resp.length - 2, 2) };
}

// ---------- BER-TLV ----------

export interface Tlv {
  tag: number;
  tagHex: string;
  value: Uint8Array;
  children?: Tlv[];
}

export function parseTlv(b: Uint8Array): Tlv[] {
  const out: Tlv[] = [];
  let i = 0;
  while (i < b.length) {
    if (b[i] === 0x00 || b[i] === 0xff) { i++; continue; } // padding
    const tagStart = i;
    const constructed = (b[i] & 0x20) !== 0;
    let tag = b[i++];
    if ((tag & 0x1f) === 0x1f) {
      do {
        if (i >= b.length) throw new Error('Truncated TLV tag');
        tag = tag * 256 + b[i];
      } while (b[i++] & 0x80);
    }
    const tagHex = bytesToHex(b.subarray(tagStart, i));
    if (i >= b.length) throw new Error(`Truncated TLV length for tag ${tagHex}`);
    let len = b[i++];
    if (len & 0x80) {
      const n = len & 0x7f;
      if (n === 0 || n > 3 || i + n > b.length) throw new Error(`Bad TLV length for tag ${tagHex}`);
      len = uintBE(b, i, n);
      i += n;
    }
    if (i + len > b.length) throw new Error(`TLV value for tag ${tagHex} overruns the data`);
    const value = b.subarray(i, i + len);
    i += len;
    const node: Tlv = { tag, tagHex, value };
    if (constructed) {
      try { node.children = parseTlv(value); } catch { /* leave as primitive */ }
    }
    out.push(node);
  }
  return out;
}

export function findTag(tlvs: Tlv[], tag: number): Tlv | undefined {
  for (const t of tlvs) {
    if (t.tag === tag) return t;
    if (t.children) {
      const f = findTag(t.children, tag);
      if (f) return f;
    }
  }
  return undefined;
}

// ---------- purse info (FCI tag B0) ----------

export interface Field {
  key: string;
  label: string;
  offset: number;
  length: number;
  raw: string;
  value: string;
}

export interface PurseInfo {
  cardNumber: string;
  issueDate: string | null;
  expiryDate: string | null;
  userCode: number;
  userType: string;
  maxBalance: number;
  fields: Field[];
}

export const USER_CODES: Record<number, string> = {
  0x01: 'Adult',
  0x02: 'Child',
  0x03: 'Senior',
  0x04: 'Youth',
  0x05: 'Disabled',
  0x0f: 'Test',
  0xff: 'Inactive',
};

export function parsePurseInfo(b: Uint8Array): PurseInfo {
  if (b.length < 39) throw new Error(`Purse info is ${b.length} bytes, expected at least 39`);
  const f = (key: string, label: string, offset: number, length: number, value: string): Field =>
    ({ key, label, offset, length, raw: bytesToHex(b.subarray(offset, offset + length)), value });
  const hexByte = (o: number) => `0x${bytesToHex(b.subarray(o, o + 1))}`;
  const cardNumber = bcdDigits(b, 4, 8);
  const issueDate = bcdDate(b, 17);
  const expiryDate = bcdDate(b, 21);
  const userCode = b[25];
  const userType = USER_CODES[userCode] ?? `Unknown (0x${userCode.toString(16).padStart(2, '0')})`;
  const maxBalance = uintBE(b, 27, 4);
  const fields: Field[] = [
    f('cardType', 'Card type', 0, 1, hexByte(0)),
    f('alg', 'Algorithm', 1, 1, hexByte(1)),
    f('vk', 'Key version', 2, 1, hexByte(2)),
    f('idCenter', 'Issuer centre', 3, 1, hexByte(3)),
    f('csn', 'Card number', 4, 8, cardNumber.replace(/(.{4})(?=.)/g, '$1 ')),
    f('idtr', 'Transaction id (IDTR)', 12, 5, bcdDigits(b, 12, 5)),
    f('issueDate', 'Issue date', 17, 4, issueDate ?? '—'),
    f('expiryDate', 'Expiry date', 21, 4, expiryDate ?? '—'),
    f('userCode', 'User type', 25, 1, userType),
    f('disRate', 'Discount rate', 26, 1, String(b[26])),
    f('balMax', 'Max balance', 27, 4, `${maxBalance.toLocaleString('en-US')} KRW`),
    f('bra', 'Branch code', 31, 2, String(uintBE(b, 31, 2))),
    f('mmax', 'Max payment', 33, 4, `${uintBE(b, 33, 4).toLocaleString('en-US')} KRW`),
    f('tcode', 'Telecom code', 37, 1, hexByte(37)),
    f('ccode', 'Company code', 38, 1, hexByte(38)),
  ];
  if (b.length > 39) fields.push(f('rfu', 'Reserved', 39, b.length - 39, '—'));
  return { cardNumber, issueDate, expiryDate, userCode, userType, maxBalance, fields };
}

// ---------- transactions (SFI 4 records) ----------

export interface Transaction {
  record: number;
  type: number;
  typeLabel: string;
  balanceAfter: number;
  sequence: number;
  amount: number;
  time: string | null;
  raw: string;
}

export const TRANSACTION_TYPES: Record<number, string> = {
  0x01: 'Payment',
  0x02: 'Top-up',
};

export function parseTransaction(b: Uint8Array, record: number): Transaction | null {
  if (b.length < 33) return null;
  if (b.every((x) => x === 0x00) || b.every((x) => x === 0xff)) return null;
  const type = b[0];
  return {
    record,
    type,
    typeLabel: TRANSACTION_TYPES[type] ?? `Unknown (0x${type.toString(16).padStart(2, '0')})`,
    balanceAfter: uintBE(b, 2, 4),
    sequence: uintBE(b, 6, 4),
    amount: uintBE(b, 10, 4),
    time: bcdDateTime(b, 26),
    raw: bytesToHex(b),
  };
}

// ---------- whole dump ----------

export interface DecodedCard {
  issuer: string;
  currency: string;
  minorUnits: number;
  aid: string;
  uid?: string;
  balance: number | null;
  balanceSource: 'card' | 'last-transaction' | 'none';
  purse: PurseInfo | null;
  fciTlv: Tlv[];
  transactions: Transaction[];
  warnings: string[];
}

export function decodeDump(d: CardDump): DecodedCard {
  const warnings: string[] = [];
  const aid = d.aid.toUpperCase();
  const issuer = KSX6924_AIDS[aid] ?? 'Unknown KS X 6924 issuer';

  let fciTlv: Tlv[] = [];
  let purse: PurseInfo | null = null;
  try {
    fciTlv = parseTlv(hexToBytes(d.fci ?? ''));
    const b0 = findTag(fciTlv, 0xb0);
    if (b0) purse = parsePurseInfo(b0.value);
    else warnings.push('No purse info (tag B0) in the SELECT response.');
  } catch (e) {
    warnings.push(`Card details couldn’t be read (${(e as Error).message}).`);
  }

  const transactions: Transaction[] = [];
  (d.records ?? []).forEach((hex, i) => {
    try {
      const t = parseTransaction(hexToBytes(hex), i + 1);
      if (t) transactions.push(t);
    } catch (e) {
      warnings.push(`Transaction record ${i + 1} couldn’t be read (${(e as Error).message}).`);
    }
  });

  let balance: number | null = null;
  let balanceSource: DecodedCard['balanceSource'] = 'none';
  if (d.balance) {
    const b = hexToBytes(d.balance);
    if (b.length === 4) { balance = uintBE(b, 0, 4); balanceSource = 'card'; }
    else warnings.push(`The balance in this scan is ${b.length} bytes long instead of 4, so it couldn’t be read.`);
  }
  if (balance === null && transactions.length > 0) {
    balance = transactions[0].balanceAfter;
    balanceSource = 'last-transaction';
    warnings.push('The card didn’t report its balance directly. The available balance shown is from its latest transaction.');
  }

  const { currency, minorUnits } = ISSUER_CURRENCY[aid] ?? { currency: 'KRW', minorUnits: 1 };
  return { issuer, currency, minorUnits, aid, uid: d.uid, balance, balanceSource, purse, fciTlv, transactions, warnings };
}

/** Accepts a dump JSON string, or fails with a readable message. */
export function parseDumpJson(text: string): CardDump {
  let obj: unknown;
  const notAScan = 'This file isn’t a Veylo scan. Choose a scan file exported from the Veylo app.';
  try { obj = JSON.parse(text); } catch { throw new Error(notAScan); }
  const d = obj as Partial<CardDump>;
  if (!d || typeof d !== 'object' || d.format !== DUMP_FORMAT) throw new Error(notAScan);
  if (typeof d.aid !== 'string' || typeof d.fci !== 'string' || !Array.isArray(d.records)) {
    throw new Error('This scan file is incomplete. Scan the card again and export a new file.');
  }
  return d as CardDump;
}
