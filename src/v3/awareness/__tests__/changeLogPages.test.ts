import { describe, expect, it, jest, beforeEach } from '@jest/globals';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { awarenessClient } from '@/v3/awareness/client';
import { readAllChanges } from '@/v3/awareness/changeLogPages';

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

beforeEach(() => {
  mockGetChangeLog.mockClear();
});

describe('awarenessClient.getChanges pages the whole change log (F30)', () => {
  it('returns every change since the seen revision, including a revision larger than one page', async () => {
    const result = await awarenessClient.getChanges(7, 400);
    const expected = LOG.filter((e) => e.revision > 400);
    expect(result.success).toBe(true);
    expect(result.currentRevision).toBe(601);
    expect(result.entries).toHaveLength(expected.length); // 900: 100 + 700 + 100
    expect(result.entries!.map(key)).toEqual(expected.map(key));
    expect(new Set(result.entries!.map(key)).size).toBe(expected.length);
    // The oldest unseen revision (401) and every entry of the 700-entry revision are present.
    expect(result.entries!.some((e) => e.revision === 401)).toBe(true);
    expect(result.entries!.filter((e) => e.revision === 501)).toHaveLength(700);
  });

  it('continues inside one revision with a (revision, entryIndex) cursor', async () => {
    await awarenessClient.getChanges(7, 400);
    const cursors = mockGetChangeLog.mock.calls.map(([, o]) => o?.before);
    expect(cursors[0]).toBeUndefined();
    expect(cursors[1]).toEqual({ revision: 501, entryIndex: 300 });
    expect(mockGetChangeLog.mock.calls.every(([, o]) => o?.sinceRevision === 400 && o?.limit === 500)).toBe(true);
  });
});

describe('awarenessClient.getChanges with a wanted filter (first visit)', () => {
  it('stops paging once the oldest entry read is no longer wanted', async () => {
    const result = await awarenessClient.getChanges(7, 0, (e) => e.revision > 550);
    expect(mockGetChangeLog).toHaveBeenCalledTimes(1);
    expect(result.entries).toHaveLength(500);
    expect(result.entries!.filter((e) => e.revision > 550)).toHaveLength(51);
  });

  it('keeps paging while entries are still wanted', async () => {
    const result = await awarenessClient.getChanges(7, 0, (e) => e.revision >= 501);
    expect(mockGetChangeLog).toHaveBeenCalledTimes(2);
    expect(result.entries!.filter((e) => e.revision >= 501)).toHaveLength(800);
  });
});

describe('readAllChanges', () => {
  const ok = (entries: V3ChangeLogEntry[]) => ({ success: true, available: true, currentRevision: 9, entries });

  it('stops after a short page and reads once when everything fits', async () => {
    const read = jest.fn(async () => ok([entry(2, 0), entry(1, 0)]));
    const result = await readAllChanges(read, { sinceRevision: 0, pageSize: 3 });
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.entries).toHaveLength(2);
  });

  it('reads one more (empty) page when the log is an exact multiple of the page', async () => {
    const pages = [[entry(4, 0), entry(3, 0)], [entry(2, 0), entry(1, 0)], []];
    const read = jest.fn(async () => ok(pages.shift()!));
    const result = await readAllChanges(read, { pageSize: 2 });
    expect(read).toHaveBeenCalledTimes(3);
    expect(result.entries!.map((e) => e.revision)).toEqual([4, 3, 2, 1]);
  });

  it('returns a failed or unavailable later page as is, never a partial list', async () => {
    const pages = [ok([entry(4, 0), entry(3, 0)]), { success: false, available: true, error: 'Failed to load change history.' }];
    const result = await readAllChanges(jest.fn(async () => pages.shift()!), { sinceRevision: 0, pageSize: 2 });
    expect(result).toEqual({ success: false, available: true, error: 'Failed to load change history.' });

    const unconfigured = { success: true, available: false, reason: 'unconfigured' as const, currentRevision: 0, entries: [] };
    expect(await readAllChanges(jest.fn(async () => unconfigured), { sinceRevision: 0, pageSize: 2 })).toBe(unconfigured);
  });

  it('fails instead of repeating entries or looping when the store ignores the cursor', async () => {
    const read = jest.fn(async () => ok([entry(4, 1), entry(4, 0)]));
    const result = await readAllChanges(read, { sinceRevision: 0, pageSize: 2 });
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.success).toBe(false);
    expect(result.entries).toBeUndefined();
  });

  it('a save landing between pages is neither duplicated nor half-read; the next poll gets it', async () => {
    const log = [entry(5, 0), entry(4, 1), entry(4, 0), entry(3, 0)];
    const read = jest.fn(async ({ limit, sinceRevision, before }: { limit: number; sinceRevision?: number; before?: { revision: number; entryIndex: number } }) => {
      const page = log
        .filter((e) => (sinceRevision === undefined || e.revision > sinceRevision) && (!before || e.revision < before.revision || (e.revision === before.revision && e.entryIndex < before.entryIndex)))
        .slice(0, limit);
      if (read.mock.calls.length === 1) log.unshift(entry(6, 0)); // saved after the first page
      return { success: true, available: true, currentRevision: read.mock.calls.length === 1 ? 5 : 6, entries: page };
    });
    const result = await readAllChanges(read, { sinceRevision: 2, pageSize: 2 });
    expect(result.currentRevision).toBe(5);
    expect(result.entries!.map(key)).toEqual(['5:0', '4:1', '4:0', '3:0']);
  });
});
