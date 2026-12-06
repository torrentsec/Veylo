import { describe, expect, it } from 'vitest';
import { dataStatus, formatCardTime, formatMoney, FRESH_FOR_MS } from './format';

describe('dataStatus', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  it('marks recent scans as up to date and old ones as needing an update', () => {
    expect(dataStatus('2026-12-06T08:00:00Z', 'android', now)).toBe('current');
    expect(dataStatus(new Date(now - FRESH_FOR_MS - 1).toISOString(), 'ios', now)).toBe('stale');
  });
  it('never presents example data as current', () => {
    expect(dataStatus('2026-12-06T11:59:00Z', 'sample', now)).toBe('example');
  });
  it('flags a missing scan time', () => {
    expect(dataStatus(undefined, 'android', now)).toBe('unavailable');
  });
});

describe('formatting', () => {
  it('uses the card currency and minor units', () => {
    expect(formatMoney(12450, 'KRW')).toMatch(/12,450|12\.450|12 450/);
    expect(formatMoney(1250, 'NZD', 100)).toMatch(/12[.,]50/);
  });
  it('shows card times in the card time zone', () => {
    // 18:32 KST is 09:32 UTC; formatting in Asia/Seoul must give back 18:32.
    expect(formatCardTime('2026-12-05T18:32:14+09:00', 'Asia/Seoul')).toMatch(/18:32|6:32/);
    expect(formatCardTime(null, 'Asia/Seoul')).toBe('Time not recorded');
  });
});
