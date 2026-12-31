import 'server-only';

import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import { hasActiveFillToken } from '@/lib/v3/global/fillToken';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { readRockObjectCache, writeRockObjectCache } from '@/server-actions/internal/rockObjectCache';

const CHANNEL_PAGE_SIZE = 200;
/** A backstop against a Rock that keeps answering full pages; far above today's few thousand runsheets. */
const CHANNEL_PAGE_LIMIT = 100;

/** Guid is what a Global runsheet is known by; ForeignGuid is the special event id; ForeignId the "still being filled" marker of a runsheet being made. */
export type ChannelRow = { Id: number; Name: string; Guid?: string | null; ForeignGuid?: string | null; ForeignId?: number | string | null };

const CHANNEL_SELECT = 'Id,Name,Guid,ForeignGuid,ForeignId';

/** The whole list's entry in the shared Rock read cache (not a Rock URL: it names one cached value). */
const CHANNEL_LIST_CACHE_PATH = '/ContentChannels#all-runsheets';
const CHANNEL_LIST_CACHE_PARAMS = { ContentChannelTypeId: 13, $select: CHANNEL_SELECT };

/**
 * Every runsheet channel (Id, Name, Guid and the two Foreign fields only, the same for every person; access is
 * decided per request after this). A half-made Global runsheet is left out. The whole list is one entry in the shared Rock read cache, so a Home or
 * Services load does not page through Rock each time. The entry lives ROCK_CACHE_TTL_SECONDS and
 * every Rock write this app makes clears it, so a service created, renamed or deleted here shows
 * on the next load. One entry for the whole list, never a page each, so a list read from the
 * cache is always one consistent read.
 */
export async function fetchAllRunsheetChannels(): Promise<ChannelRow[]> {
  // A fresh read goes straight to Rock and leaves the list's cache entry as it is.
  if (callerWantsFreshReads()) return readAllRunsheetChannels();
  const cached = await readRockObjectCache(CHANNEL_LIST_CACHE_PATH, 'GET', CHANNEL_LIST_CACHE_PARAMS);
  if (cached.hit && Array.isArray(cached.value)) return cached.value as ChannelRow[];
  const channels = await readAllRunsheetChannels();
  await writeRockObjectCache(CHANNEL_LIST_CACHE_PATH, 'GET', CHANNEL_LIST_CACHE_PARAMS, channels);
  return channels;
}

/**
 * Every runsheet channel, newest first, read a page at a time so older
 * (archived) ones are not cut off. Pages are keyed on the last Id seen and
 * read fresh, so a runsheet created or deleted mid-read neither repeats nor
 * drops a row at a page boundary. A Global runsheet still being filled is not
 * one yet, so it is left out. An answer that is not a list throws: it is never
 * read as no runsheets.
 */
async function readAllRunsheetChannels(): Promise<ChannelRow[]> {
  const byId = new Map<number, ChannelRow>();
  let before: number | null = null;
  for (let page = 0; page < CHANNEL_PAGE_LIMIT; page++) {
    const rows = (await rockGet(
      '/ContentChannels',
      {
        $filter: `ContentChannelTypeId eq 13${before === null ? '' : ` and Id lt ${before}`}`,
        $select: CHANNEL_SELECT,
        $orderby: 'Id desc',
        $top: CHANNEL_PAGE_SIZE,
      },
      true,
      { mustBeList: true },
    )) as ChannelRow[];
    for (const row of rows) {
      if (isGlobalRunsheetTitle(row.Name) && hasActiveFillToken(row)) continue;
      byId.set(Number(row.Id), row);
    }
    const lastId = Number(rows[rows.length - 1]?.Id);
    if (rows.length < CHANNEL_PAGE_SIZE || !Number.isFinite(lastId)) return [...byId.values()];
    before = lastId;
  }
  console.warn('[v3/services] runsheet channel paging stopped at the page limit', { pages: CHANNEL_PAGE_LIMIT });
  return [...byId.values()];
}
