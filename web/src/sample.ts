// A SYNTHETIC dump built to the documented layout. It's not a real card. It powers the
// "Load sample" button and the tests.
import { bytesToHex, DUMP_FORMAT, type CardDump } from './ksx6924';

function u32(n: number) {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}
function bcd(digits: string) {
  const out: number[] = [];
  for (let i = 0; i < digits.length; i += 2) out.push(parseInt(digits.slice(i, i + 2), 16));
  return out;
}

export function purseInfoBytes(): number[] {
  return [
    0x00, 0x11, 0x02, 0x08, // cardType alg vk idCenter
    ...bcd('1010123456789012'), // csn
    ...bcd('0000004321'), // idtr
    ...bcd('20230115'), // issue
    ...bcd('20330114'), // expiry
    0x01, 0x00, // userCode adult, disRate
    ...u32(500000), // balMax
    0x00, 0x2a, // bra
    ...u32(500000), // mmax
    0x00, 0x01, // tcode ccode
    0, 0, 0, 0, 0, 0, 0, 0, // rfu
  ];
}

function record(type: number, balanceAfter: number, seq: number, amount: number, when: string): string {
  const b = [
    type, 0x00, ...u32(balanceAfter), ...u32(seq), ...u32(amount),
    ...new Array(12).fill(0x00),
    ...bcd(when),
    ...new Array(13).fill(0x00),
  ];
  return bytesToHex(new Uint8Array(b));
}

export function sampleDump(): CardDump {
  const b0 = purseInfoBytes();
  const fciInner = [0x84, 0x07, 0xd4, 0x10, 0x00, 0x00, 0x03, 0x00, 0x01, 0xb0, b0.length, ...b0];
  const fci = bytesToHex(new Uint8Array([0x6f, fciInner.length, ...fciInner]));
  const records = [
    record(0x01, 12450, 108, 1400, '20261205183214'),
    record(0x01, 13850, 107, 1550, '20261205081102'),
    record(0x02, 15400, 106, 10000, '20261204201530'),
    record(0x01, 5400, 105, 1400, '20261204075944'),
    record(0x01, 6800, 104, 1500, '20261203191207'),
  ];
  const balance = bytesToHex(new Uint8Array(u32(12450)));
  return {
    format: DUMP_FORMAT,
    scannedAt: '2026-12-06T00:00:00Z',
    platform: 'sample',
    uid: '00000000',
    aid: 'D4100000030001',
    fci,
    balance,
    records,
    extraRecords: [],
    apduLog: [
      { label: 'SELECT T-money', command: '00A4040007D410000003000100', response: fci + '9000' },
      { label: 'GET BALANCE', command: '904C000004', response: balance + '9000' },
      ...records.map((r, i) => ({
        label: `READ RECORD ${i + 1}`,
        command: `00B2${(i + 1).toString(16).padStart(2, '0').toUpperCase()}2400`,
        response: r + '9000',
      })),
      { label: `READ RECORD ${records.length + 1}`, command: '00B2062400', response: '6A83' },
    ],
  };
}
