import { describe, expect, it, jest } from '@jest/globals';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { historyClient } from '@/v3/history/client';
import { groupVersions } from '@/v3/history/model';

function entry(revision: number, entryIndex: number): V3ChangeLogEntry {
  return {
    id: revision * 10_000 + entryIndex,
    channelId: 7,
    revision,
    entryIndex,
    actorPersonId: 2,
    actorDisplayName: 'Paolo Reyes',
    changedAt: '2026-12-13T01:00:00.000Z',
    itemId: null,
    fieldKey: 'Title',
    beforeValue: null,
    afterValue: null,
    summary: `r${revision}e${entryIndex}`,
  };
}

/** 1,300 entries: revisions 1-500 with one entry each, revision 501 with 700, revision 502-601 with one. */
const LOG: V3ChangeLogEntry[] = [
  ...Array.from({ length: 500 }, (_, i) => entry(i + 1, 0)),
  ...Array.from({ length: 700 }, (_, i) => entry(501, i)),
  ...Array.from({ length: 100 }, (_, i) => entry(502 + i, 0)),
].sort((a, b) => b.revision - a.revision || b.entryIndex - a.entryIndex);

/** Behaves like the store: newest first, `sinceRevision` exclusive, `before` strictly older, `limit`. */
const mockGetChangeLog = jest.fn(
  async (_channelId: number, options?: { limit?: number; sinceRevision?: number; before?: { revision: number; entryIndex: number } }) => {
    const since = options?.sinceRevision;
    const before = options?.before;
    const rows = LOG.filter(
      (e) =>
        (since === undefined || e.revision > since) &&
        (!before || e.revision < before.revision || (e.revision === before.revision && e.entryIndex < before.entryIndex)),
    ).slice(0, options?.limit ?? 100);
    return { success: true, available: true, currentRevision: 601, entries: rows };
  },
);

jest.mock('@/server-actions/v3/store/changeLog', () => ({
  v3GetChangeLog: (...args: [number, never]) => mockGetChangeLog(...args),
}));

const key = (e: V3ChangeLogEntry) => `${e.revision}:${e.entryIndex}`;

describe('historyClient.listChanges loads every saved change (F31)', () => {
  it('lists all 1,300 entries across pages, oldest version included', async () => {
    const result = await historyClient.listChanges(7);
    expect(result.success).toBe(true);
    expect(result.entries).toHaveLength(LOG.length);
    expect(result.entries!.map(key)).toEqual(LOG.map(key));
    expect(mockGetChangeLog.mock.calls.every(([, o]) => o?.sinceRevision === undefined)).toBe(true);
    const versions = groupVersions(result.entries!);
    expect(versions).toHaveLength(601);
    expect(versions.some((v) => v.revision === 1)).toBe(true);
  });
});
