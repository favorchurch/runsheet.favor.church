/**
 * The shared song list (issue 669): the parsed library and what usage is counted from, in the Next.js data
 * cache. Why it has a cache of its own: docs/caching.md. Nothing in it depends on who asks, and nothing here
 * checks access: the actions decide that before they call, and what a person may see of it after.
 */
import 'server-only';

import { randomUUID } from 'node:crypto';
import { revalidateTag, unstable_cache } from 'next/cache';
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external';
import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { parseLibrary, type ParsedLibrary } from '@/lib/v3/songs/library';
import { linkedSources, summarise, usesFor, type UsageSources } from '@/lib/v3/songs/usage';
import type { SongUsageSummary } from '@/lib/v3/songs/types';
import { logFailure, type SongViewer } from './asViewer';
import { readSongItemsDirect } from './songItems';
import { growSchedulesFor, readSummarySourcesDirect } from './usageReads';

/** How old an entry may be when it is handed out. */
export const SONGS_CACHE_SECONDS = 5 * 60;
/**
 * Next reads an entry anew this much before its limit, and stores what it read. It dates an entry when it is
 * stored, later than the read began, so without this every request between the two would read Rock for itself.
 */
const REFRESH_BEFORE_SECONDS = 30;
/** Next stores no entry over 2 MB. An entry over this is logged. */
export const SONGS_ENTRY_WARN_BYTES = 1_500_000;
/** Dropped by a song save or add in this app, and by nothing else. */
const LIBRARY_TAG = 'v3-songs';

interface Entry<T> {
  /** When reading Rock began (epoch ms). */
  readAt: number;
  value: T;
}

/**
 * Next also drops an entry that was read during a request when the request's path is revalidated, which other
 * saves do for every path (`revalidatePath('/', 'layout')`). It leaves those tags off a read made outside the
 * request's store, so that is where these are made. This leans on a Next internal; sharedSongs.test.ts runs the
 * real cache against it, so a Next upgrade that moves it fails there.
 */
const outsideRequest = <T>(read: () => T): T => (workUnitAsyncStorage.getStore() ? workUnitAsyncStorage.exit(read) : read());

/**
 * As rosterCache.ts: a random text that a song save replaces. It is part of the library's key and is read before
 * Rock is, so a read that began before a save and ended after it is stored where nobody looks.
 */
const readWriteMark = () =>
  outsideRequest(() => unstable_cache(async () => randomUUID(), ['v3-songs-mark'], { tags: [LIBRARY_TAG], revalidate: false })());

/**
 * Thrown inside the cached function, which is how Next is kept from storing: an empty answer of Rock goes to the
 * request that read it and to no other, and a good entry that was being read again stays.
 */
const EMPTY_ANSWER = new Error('Rock answered with an empty list, which is not kept');

/**
 * One entry, at most SONGS_CACHE_SECONDS old. Next hands out an entry past its time once more while it reads a
 * new one behind it: the entry's own age decides instead, and past the limit this waits for that new read. A
 * cache that fails to answer or to store costs a read of Rock, never the page.
 */
async function shared<T>(name: string, load: () => Promise<T>, isEmpty: (value: T) => boolean, tags: string[], mark: string): Promise<T> {
  let reading: Promise<Entry<T>> | undefined;
  const read = async (): Promise<Entry<T>> => {
    const readAt = Date.now();
    const entry = { readAt, value: await load() };
    const bytes = Buffer.byteLength(JSON.stringify(entry));
    if (bytes > SONGS_ENTRY_WARN_BYTES) console.warn(`[v3/songs] ${name} is ${bytes} bytes; Next stores no entry over 2 MB`);
    return entry;
  };
  const readToKeep = async () => {
    const fresh = await (reading = read());
    if (isEmpty(fresh.value)) throw EMPTY_ANSWER;
    return fresh;
  };
  let entry: Entry<T> | undefined;
  try {
    entry = await outsideRequest(() =>
      unstable_cache((_mark: string) => readToKeep(), [name], {
        tags,
        revalidate: SONGS_CACHE_SECONDS - REFRESH_BEFORE_SECONDS,
      })(mark),
    );
  } catch (error) {
    // When it is Rock that failed, `reading` holds that failure and it is thrown below.
    if (error !== EMPTY_ANSWER) logFailure(`${name} cache`, error);
  }
  if (entry && Date.now() - entry.readAt <= SONGS_CACHE_SECONDS * 1000) return entry.value;
  return (await (reading ?? read())).value;
}

const loadLibrary = async () => parseLibrary(await readSongItemsDirect());
const loadSources = async () => linkedSources(await readSummarySourcesDirect());
const noSongs = ({ songs }: ParsedLibrary) => songs.length === 0;
/* `linkedSources` keeps no runsheet when the links, the rows or the runsheets came empty. */
const nothingToCount = ({ channels }: UsageSources) => channels.length === 0;

export async function readSharedLibrary(): Promise<ParsedLibrary> {
  if (callerWantsFreshReads()) return loadLibrary();
  let mark: string;
  try {
    mark = await readWriteMark();
  } catch (error) {
    // Without a mark an entry could outlive a save, so none is used.
    logFailure('song list mark', error);
    return loadLibrary();
  }
  return shared('v3-songs-library', loadLibrary, noSongs, [LIBRARY_TAG], mark);
}

/** A song save does not change what was sung, so this entry has no mark and no tag. */
const readSharedSources = (): Promise<UsageSources> =>
  callerWantsFreshReads() ? loadSources() : shared('v3-songs-usage', loadSources, nothingToCount, [], '');

/** How often and when each song was sung, counting only the services this person may see. */
export async function readSharedUsage(person: SongViewer): Promise<Record<number, SongUsageSummary>> {
  const [sources, growSchedules] = await Promise.all([readSharedSources(), growSchedulesFor(person)]);
  return summarise(usesFor(sources, { session: person.session, growSchedules, now: new Date() }));
}

/** After a song was saved or added: the next read of the list, by anyone, reads Rock. */
export function forgetSharedLibrary(): void {
  try {
    revalidateTag(LIBRARY_TAG);
  } catch (error) {
    // The write happened, and the entry still goes by age.
    logFailure('song list purge', error);
  }
}
