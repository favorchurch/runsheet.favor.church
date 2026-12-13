import { describe, expect, it } from '@jest/globals';
import {
  computePresenceExpiry,
  filterActivePresence,
  isPresenceActive,
  PRESENCE_TTL_MS,
  PRESENCE_TTL_SECONDS,
} from './presence';
import type { V3PresenceEntry } from './types';

describe('V3 store presence TTL (45s)', () => {
  const baseMs = Date.parse('2026-10-11T02:00:00.000Z');

  it('uses a 45-second TTL', () => {
    expect(PRESENCE_TTL_SECONDS).toBe(45);
    expect(PRESENCE_TTL_MS).toBe(45_000);
    expect(computePresenceExpiry(baseMs)).toBe('2026-10-11T02:00:45.000Z');
  });

  it('marks presence active before 45s and expired at or after 45s without heartbeats', () => {
    const entry = {
      lastHeartbeatAt: new Date(baseMs).toISOString(),
      expiresAt: computePresenceExpiry(baseMs),
    };

    expect(isPresenceActive(entry, baseMs)).toBe(true);
    expect(isPresenceActive(entry, baseMs + 44_999)).toBe(true);
    expect(isPresenceActive(entry, baseMs + 45_000)).toBe(false);
    expect(isPresenceActive(entry, baseMs + 60_000)).toBe(false);
    expect(isPresenceActive(entry, Number.NaN)).toBe(false);
    expect(isPresenceActive(entry, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('rejects entries with a stale heartbeat even if expiresAt was artificially extended', () => {
    const staleEntry = {
      lastHeartbeatAt: new Date(baseMs).toISOString(),
      expiresAt: new Date(baseMs + 120_000).toISOString(),
    };
    expect(isPresenceActive(staleEntry, baseMs + 45_000)).toBe(false);
  });

  it('filters expired entries and sorts active entries by most recent heartbeat first', () => {
    const entries: V3PresenceEntry[] = [
      {
        channelId: 42,
        personId: 1,
        displayName: 'Expired User',
        mode: 'viewing',
        editingItemId: null,
        lastHeartbeatAt: new Date(baseMs - 50_000).toISOString(),
        expiresAt: new Date(baseMs - 5_000).toISOString(),
      },
      {
        channelId: 42,
        personId: 2,
        displayName: 'Older Active',
        mode: 'viewing',
        editingItemId: null,
        lastHeartbeatAt: new Date(baseMs - 20_000).toISOString(),
        expiresAt: new Date(baseMs + 25_000).toISOString(),
      },
      {
        channelId: 42,
        personId: 3,
        displayName: 'Newest Active',
        mode: 'editing',
        editingItemId: 99,
        lastHeartbeatAt: new Date(baseMs - 2_000).toISOString(),
        expiresAt: new Date(baseMs + 43_000).toISOString(),
      },
    ];

    const active = filterActivePresence(entries, baseMs);
    expect(active.map((e) => e.personId)).toEqual([3, 2]);
  });
});
