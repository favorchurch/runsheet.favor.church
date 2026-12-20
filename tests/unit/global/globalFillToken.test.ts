import { describe, expect, it } from '@jest/globals';
import {
  GLOBAL_FILL_TOKEN_STALE_MS,
  hasActiveFillToken,
  isStaleFillToken,
} from '@/lib/v3/global/fillToken';

// 2026-12-20 12:00:00 in Asia/Manila (UTC+8) is 04:00:00Z.
const NOW = Date.parse('2026-12-20T04:00:00Z');
const manilaAgo = (ms: number) => new Date(NOW + 8 * 3_600_000 - ms).toISOString().replace('Z', '');

describe('Global fill token helpers', () => {
  it('treats only a positive integer ForeignId as an active token', () => {
    expect(hasActiveFillToken({ ForeignId: 12345 })).toBe(true);
    expect(hasActiveFillToken({ ForeignId: '12345' })).toBe(true);
    for (const value of [null, undefined, '', 0, '0', -5, 'abc', 1.5]) {
      expect(hasActiveFillToken({ ForeignId: value })).toBe(false);
    }
  });

  it('is stale only past five minutes, reading Rock timestamps as Asia/Manila', () => {
    expect(GLOBAL_FILL_TOKEN_STALE_MS).toBe(5 * 60 * 1000);
    const token = { ForeignId: 777 };
    expect(isStaleFillToken({ ...token, ModifiedDateTime: manilaAgo(4 * 60_000) }, NOW)).toBe(false);
    expect(isStaleFillToken({ ...token, ModifiedDateTime: manilaAgo(6 * 60_000) }, NOW)).toBe(true);
    // Read as UTC the same text would be 8 hours old, so this proves the Manila reading.
    expect(isStaleFillToken({ ...token, CreatedDateTime: manilaAgo(60_000) }, NOW)).toBe(false);
  });

  it('uses the newest of ModifiedDateTime and CreatedDateTime and honors explicit zones', () => {
    const token = { ForeignId: 777 };
    expect(
      isStaleFillToken(
        { ...token, CreatedDateTime: manilaAgo(60 * 60_000), ModifiedDateTime: manilaAgo(60_000) },
        NOW,
      ),
    ).toBe(false);
    expect(isStaleFillToken({ ...token, CreatedDateTime: '2026-12-20T03:50:00Z' }, NOW)).toBe(true);
    expect(isStaleFillToken({ ...token, CreatedDateTime: '2026-12-20T11:58:00+08:00' }, NOW)).toBe(false);
  });

  it('never calls a cleared token stale and keeps a token with no readable timestamp fresh', () => {
    expect(isStaleFillToken({ ForeignId: null, CreatedDateTime: manilaAgo(60 * 60_000) }, NOW)).toBe(false);
    expect(isStaleFillToken({ ForeignId: 777 }, NOW)).toBe(false);
    expect(isStaleFillToken({ ForeignId: 777, ModifiedDateTime: 'not a date' }, NOW)).toBe(false);
  });
});
