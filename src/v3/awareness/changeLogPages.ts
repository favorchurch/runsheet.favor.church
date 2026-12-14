import type { V3ChangeLogEntry, V3GetChangeLogResult } from '@/lib/v3/store/types';

/** The most entries the store returns in one change-log read. */
export const CHANGE_LOG_PAGE = 500;

export interface ChangeLogPageQuery {
  limit: number;
  sinceRevision?: number;
  /** The last entry of the previous page: read only entries older than it. */
  before?: { revision: number; entryIndex: number };
}

/**
 * Reads every change-log entry (newer than `sinceRevision` when given), newest first, by paging
 * with an older-page cursor until a short page. The cursor is a (revision, entryIndex) pair, so one
 * revision larger than a page still reads whole. A failed or unavailable page is returned as is.
 */
export async function readAllChanges(
  read: (query: ChangeLogPageQuery) => Promise<V3GetChangeLogResult>,
  sinceRevision?: number,
  pageSize = CHANGE_LOG_PAGE,
): Promise<V3GetChangeLogResult> {
  const entries: V3ChangeLogEntry[] = [];
  let first: V3GetChangeLogResult | null = null;
  let before: ChangeLogPageQuery['before'];
  for (;;) {
    const page = await read({ limit: pageSize, sinceRevision, before });
    if (!page.success || !page.available) return page;
    first ??= page;
    const rows = page.entries ?? [];
    entries.push(...rows);
    if (rows.length < pageSize) break;
    const last = rows[rows.length - 1];
    // A cursor that does not move older would loop forever: stop rather than repeat a page.
    if (before && (last.revision > before.revision || (last.revision === before.revision && last.entryIndex >= before.entryIndex))) {
      break;
    }
    before = { revision: last.revision, entryIndex: last.entryIndex };
  }
  return { ...first, entries };
}
