import { describe, expect, it } from 'vitest';
import {
  bcdDateTime, decodeDump, findTag, hexToBytes, parseDumpJson, parsePurseInfo,
  parseTlv, parseTransaction, splitStatus,
} from './ksx6924';
import { purseInfoBytes, sampleDump } from './sample';

describe('helpers', () => {
  it('splits the status word', () => {
    const { data, sw } = splitStatus(hexToBytes('000027109000'));
    expect(sw).toBe(0x9000);
    expect(data.length).toBe(4);
  });
  it('decodes BCD date-times as KST', () => {
    expect(bcdDateTime(hexToBytes('20261205183214'), 0)).toBe('2026-12-05T18:32:14+09:00');
    expect(bcdDateTime(hexToBytes('00000000000000'), 0)).toBeNull();
    expect(bcdDateTime(hexToBytes('20261345000000'), 0)).toBeNull();
  });
  it('parses multi-byte tags and long lengths', () => {
    const long = '00'.repeat(130);
    const t = parseTlv(hexToBytes(`9F3881${(130).toString(16)}${long}`));
    expect(t[0].tagHex).toBe('9F38');
    expect(t[0].value.length).toBe(130);
  });
  it('rejects truncated TLV', () => {
    expect(() => parseTlv(hexToBytes('6F10B005'))).toThrow();
  });
});

describe('purse info', () => {
  it('decodes the documented fields', () => {
    const p = parsePurseInfo(new Uint8Array(purseInfoBytes()));
    expect(p.cardNumber).toBe('1010123456789012');
    expect(p.issueDate).toBe('2023-01-15');
    expect(p.expiryDate).toBe('2033-01-14');
    expect(p.userType).toBe('Adult');
    expect(p.maxBalance).toBe(500000);
    expect(p.fields.find((f) => f.key === 'csn')?.value).toBe('1010 1234 5678 9012');
  });
  it('rejects short blocks', () => {
    expect(() => parsePurseInfo(new Uint8Array(10))).toThrow();
  });
});

describe('transactions', () => {
  it('skips empty slots', () => {
    expect(parseTransaction(new Uint8Array(46), 1)).toBeNull();
    expect(parseTransaction(new Uint8Array(46).fill(0xff), 1)).toBeNull();
  });
});

describe('decodeDump', () => {
  it('decodes the sample end to end', () => {
    const d = decodeDump(sampleDump());
    expect(d.issuer).toBe('T-money');
    expect(d.currency).toBe('KRW');
    expect(d.balance).toBe(12450);
    expect(d.balanceSource).toBe('card');
    expect(d.warnings).toEqual([]);
    expect(findTag(d.fciTlv, 0xb0)).toBeDefined();
    expect(d.transactions).toHaveLength(5);
    expect(d.transactions[0]).toMatchObject({ typeLabel: 'Payment', amount: 1400, balanceAfter: 12450, sequence: 108 });
    expect(d.transactions[2].typeLabel).toBe('Top-up');
  });
  it('falls back to the latest transaction when there is no balance', () => {
    const dump = { ...sampleDump(), balance: undefined };
    const d = decodeDump(dump);
    expect(d.balance).toBe(12450);
    expect(d.balanceSource).toBe('last-transaction');
  });
  it('round-trips through JSON', () => {
    expect(parseDumpJson(JSON.stringify(sampleDump())).aid).toBe('D4100000030001');
    expect(() => parseDumpJson('{"format":"x"}')).toThrow(/isn’t a Veylo scan/);
  });
});
