/**
 * The shared song list against Next's own data cache and a fake Rock that counts what it is asked. The actions
 * and rockFetch are the real ones; no call leaves the test.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
// First, so that Next's request stores exist when the actions load them.
import { dataCache, inRequest, type DataCache } from '../../../../scripts/songs-669/nextRequest';
import { revalidatePath } from 'next/cache';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorOf, growEditor, viewerOf } from '@/lib/v3/services/testSessions';
import { SATURDAY_5PM } from '@/server-actions/v3/services/testRock';
import { rockPatch } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { SONGS_CACHE_SECONDS, SONGS_ENTRY_WARN_BYTES } from './internal/sharedSongs';
import { readSongsPage } from './readSongsPage';
import { readPageUsage } from './readSongUsage';
import { addSong, saveSong } from './saveSong';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

const session = jest.mocked(getRockSession);
const grow = jest.mocked(fetchGrowSchedules);

const lyrics = (id: number, lines: number) =>
  Array.from({ length: lines }, (_, i) => `A made-up line of song ${id}, number ${i}, with "quoted" words`).join('\n');

const item = (Id: number, lines = 2, over: Record<string, unknown> = {}) => ({
  Id,
  ContentChannelId: 18,
  Title: `Made Up Song ${Id}`,
  Content: `**Artist:** Northfield Collective\n**Key:** G\n**BPM:** 72\n---\n## Verse 1\n${lyrics(Id, lines)}`,
  Status: 2,
  Guid: `guid-${Id}`,
  CreatedDateTime: '2025-03-04T10:00:00',
  ModifiedDateTime: '2026-12-01T09:30:00',
  ...over,
});

const NOW = '2026-12-13T02:00:00Z';

let songs: Array<ReturnType<typeof item>>;
let rows: Array<{ Id: number; ContentChannelId: number; Order: number; Title: string }>;
let values: Array<{ AttributeId: number; EntityId: number; Value: string }>;
let channels: Array<{ Id: number; Name: string }>;

/** Songs, and one row in each of `services` services, which sing the songs in turn. */
function library(songCount: number, services: number, lines = 2) {
  songs = Array.from({ length: songCount }, (_, i) => item(1000 + i, lines));
  channels = Array.from({ length: services }, (_, i) => ({ Id: 5000 + i, Name: `MNL Crowne // December ${1 + (i % 12)}, 2026 // 9AM` }));
  rows = channels.map((channel, i) => ({ Id: 20000 + i, ContentChannelId: channel.Id, Order: 1, Title: 'Worship' }));
  values = rows.map((row, i) => ({ AttributeId: 10302, EntityId: row.Id, Value: String(1000 + (i % songCount)) }));
}

/** Every request, as "METHOD /Path $filter". */
let asked: string[];
let reads: Array<{ path: string; filter: string; init: RequestInit & { next?: unknown } }>;
/** Holds the answer of the next library read until it is let go. */
let holdLibrary: Promise<void> | undefined;
/** Every read is answered with an error. */
let down: boolean;

const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });

async function rock(input: unknown, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input));
  const path = url.pathname.replace('/api', '');
  const filter = url.searchParams.get('$filter') ?? '';
  const method = init.method ?? 'GET';
  asked.push(`${method} ${path} ${filter}`.trim());
  if (method === 'PATCH') {
    const id = Number(path.split('/').at(-1));
    if (path.startsWith('/ContentChannelItems/')) songs = songs.map((song) => (song.Id === id ? { ...song, ...JSON.parse(String(init.body)) } : song));
    return json(null, 204);
  }
  if (method === 'POST') {
    const made = { ...item(9000), ...JSON.parse(String(init.body)), Id: 9000 };
    songs = [...songs, made];
    return json(9000);
  }
  reads.push({ path, filter, init });
  if (down) return json({ Message: 'Rock is down' }, 500);
  if (path === '/Attributes') return json([{ Id: 10302, Key: 'SONGITEMID' }]);
  if (path === '/AttributeValues') return json(values);
  if (path === '/ContentChannels') return json(channels);
  if (filter === 'ContentChannelId eq 18') {
    // Rock answers with what it held when asked.
    const answer = json(songs);
    const held = holdLibrary;
    holdLibrary = undefined;
    await held;
    return answer;
  }
  if (filter === 'ContentChannelTypeId eq 13') return json(rows);
  const byId = /^Id eq (\d+)$/.exec(filter);
  const byGuid = /^Guid eq guid'([^']+)'$/.exec(filter);
  return json(songs.filter((song) => song.Id === Number(byId?.[1]) || song.Guid === byGuid?.[1]));
}

let cache: DataCache;
let warned: jest.SpiedFunction<typeof console.warn>;

beforeEach(() => {
  jest.resetAllMocks();
  // Sunday 13 December 2026, 10:00 in Manila. Only the date is faked; Next ages an entry by `performance`.
  jest.useFakeTimers({
    now: new Date(NOW),
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance'],
  });
  jest.spyOn(performance, 'now').mockImplementation(() => Date.now() - performance.timeOrigin);
  warned = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(global, 'fetch').mockImplementation(rock as typeof fetch);
  session.mockResolvedValue(editorOf('MNL') as never);
  grow.mockResolvedValue([{ id: 477, name: 'MNL Grow - Basics', iCalendarContent: SATURDAY_5PM, effectiveEndDate: null }]);
  cache = dataCache();
  asked = [];
  reads = [];
  holdLibrary = undefined;
  down = false;
  library(60, 12);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const later = (seconds: number) => jest.setSystemTime(Date.parse(NOW) + seconds * 1000);
const request = <T>(work: () => Promise<T>) => inRequest(cache, work);

const ok = <T extends { ok: boolean }>(answer: T) => {
  if (!answer.ok) throw new Error(`refused: ${JSON.stringify(answer)}`);
  return answer as Extract<T, { ok: true }>;
};

/** What the screen asks when it opens: the first page, then the numbers of its songs. Each is its own request. */
async function open() {
  const page = ok(await request(() => readSongsPage()));
  const usage = ok(await request(() => readPageUsage(page.songs.map((song) => song.id))));
  return { page, usage: usage.usage };
}

/** What a save elsewhere in Runsheet does to the caches: a Rock write, and for the larger ones every page. */
const unrelatedSave = () =>
  request(async () => {
    await rockPatch('/AttributeValues/1', { Value: 'x' });
    revalidatePath('/', 'layout');
  });

const titleOf = async (id: number) => ok(await request(() => readSongsPage({ find: `song ${id}` }))).songs.map((song) => song.title);
const edit = (id: number, title: string) => request(() => saveSong(id, { title: songs.find((song) => song.Id === id)!.Title }, { title }));

const LIBRARY_READ = 'GET /ContentChannelItems ContentChannelId eq 18';

describe('what an open costs Rock', () => {
  it('cold: five reads, none per song; warm: none; after an unrelated save: none', async () => {
    const cold = await open();
    expect(cold.page.songs).toHaveLength(50);
    expect(cold.usage[1000]).toMatchObject({ sung: 1 });
    expect(reads.map((read) => read.path).sort()).toEqual(
      ['/AttributeValues', '/Attributes', '/ContentChannelItems', '/ContentChannelItems', '/ContentChannels'],
    );

    reads = [];
    expect(await open()).toEqual(cold);
    expect(reads).toEqual([]);

    await unrelatedSave();
    reads = [];
    expect(await open()).toEqual(cold);
    expect(reads).toEqual([]);
  });

  it('costs the same five reads for five hundred songs and three thousand services', async () => {
    library(500, 3000);
    await open();
    expect(reads).toHaveLength(5);
  });

  it('reads the shared list straight from Rock, with no tag that a save purges', async () => {
    await open();
    expect(reads.map((read) => [read.init.cache, read.init.next])).toEqual(Array(5).fill(['no-store', undefined]));
  });

  it('does not wait for usage, or read it, for A to Z', async () => {
    ok(await request(() => readSongsPage()));
    expect(asked).toEqual([LIBRARY_READ]);
    const bySung = ok(await request(() => readSongsPage({ sort: 'most' })));
    expect(bySung.sort).toBe('most');
    expect(asked).toHaveLength(5);
  });

  it('is read again once it is five minutes old, and not while it is young', async () => {
    await open();
    reads = [];
    // From half a minute before the limit Next reads it anew behind the answer.
    later(SONGS_CACHE_SECONDS - 30);
    await open();
    expect(reads).toEqual([]);

    later(SONGS_CACHE_SECONDS + 1);
    songs = songs.map((song) => (song.Id === 1000 ? { ...song, Title: 'Changed In Rock' } : song));
    const { page } = await open();
    expect(page.songs[0].title).toBe('Changed In Rock');
    expect(reads).toHaveLength(5);
  });

  it('is stored again at its age limit also when reading Rock took a while', async () => {
    let letGo = () => {};
    holdLibrary = new Promise<void>((resolve) => (letGo = resolve));
    const cold = request(() => readSongsPage());
    while (!asked.includes(LIBRARY_READ)) await new Promise((resolve) => setImmediate(resolve));
    later(8);
    letGo();
    await cold;

    // Past the limit by the start of that read, not yet by the time it was stored.
    later(SONGS_CACHE_SECONDS + 2);
    await request(() => readSongsPage());
    reads = [];
    await request(() => readSongsPage());
    expect(reads).toEqual([]);
  });

  it('reads Rock for a caller that asked for fresh reads', async () => {
    await open();
    reads = [];
    const caller = { ...editorOf('MNL'), personId: 7, personIds: [7] } as never;
    await request(() => runAsCaller(caller, () => readSongsPage({ sort: 'last' }), { fresh: true }));
    expect(reads).toHaveLength(5);
  });
});

const total = async () => ok(await request(() => readSongsPage())).total;

describe('an empty answer of Rock', () => {
  it('for the library is handed out once and not kept', async () => {
    const all = songs;
    songs = [];
    expect(await total()).toBe(0);
    expect(reads).toHaveLength(1);
    songs = all;
    reads = [];
    expect(await total()).toBe(60);
    expect(reads).toHaveLength(1);

    reads = [];
    expect(await total()).toBe(60);
    expect(reads).toEqual([]);
  });

  it('read over a good list leaves that list until it is too old', async () => {
    expect(await total()).toBe(60);
    songs = [];
    later(SONGS_CACHE_SECONDS - 20);
    reads = [];
    expect(await total()).toBe(60);
    // Read again behind the answer, and not stored.
    expect(reads).toHaveLength(1);
    later(SONGS_CACHE_SECONDS - 10);
    expect(await total()).toBe(60);
    later(SONGS_CACHE_SECONDS + 1);
    expect(await total()).toBe(0);
  });

  it('for the song links is handed out once and not kept', async () => {
    const all = values;
    values = [];
    expect((await open()).usage).toEqual({});
    values = all;
    reads = [];
    expect((await open()).usage[1000]).toMatchObject({ sung: 1 });
    expect(reads.map((read) => read.path).sort()).toEqual(['/AttributeValues', '/Attributes', '/ContentChannelItems', '/ContentChannels']);

    reads = [];
    await open();
    expect(reads).toEqual([]);
  });

  it.each([
    ['song links', () => (values = [])],
    ['service rows', () => (rows = [])],
    ['runsheets', () => (channels = [])],
  ])('for the %s, read over good ones, leaves those numbers', async (_what, empty) => {
    const good = (await open()).usage;
    empty();
    later(SONGS_CACHE_SECONDS - 20);
    reads = [];
    expect((await open()).usage).toEqual(good);
    expect(reads.map((read) => read.path)).toContain('/AttributeValues');
    later(SONGS_CACHE_SECONDS - 10);
    expect((await open()).usage).toEqual(good);
  });
});

describe('when Rock is down', () => {
  it('hands out the entries while a refresh fails, until they are too old', async () => {
    const good = await open();
    down = true;
    later(SONGS_CACHE_SECONDS - 20);
    reads = [];
    expect(await open()).toEqual(good);
    expect(reads.length).toBeGreaterThan(0);
    later(SONGS_CACHE_SECONDS - 10);
    expect(await open()).toEqual(good);
  });

  it('answers with an error past the age limit, and reads and keeps again once Rock is back', async () => {
    await open();
    down = true;
    later(SONGS_CACHE_SECONDS + 1);
    expect(await request(() => readSongsPage())).toMatchObject({ ok: false });
    expect(await request(() => readPageUsage([1000]))).toMatchObject({ ok: false });

    down = false;
    songs = songs.map((song) => (song.Id === 1000 ? { ...song, Title: 'Changed In Rock' } : song));
    const back = await open();
    expect(back.page.songs[0].title).toBe('Changed In Rock');
    expect(back.usage[1000]).toMatchObject({ sung: 1 });
    reads = [];
    expect(await open()).toEqual(back);
    expect(reads).toEqual([]);
  });
});

describe('after a save', () => {
  it('shows an edited song on the next read, to the person who saved and to everyone else', async () => {
    expect(await titleOf(1001)).toEqual(['Made Up Song 1001']);
    expect(ok(await edit(1001, 'Renamed Song 1001')).song.title).toBe('Renamed Song 1001');
    expect(await titleOf(1001)).toEqual(['Renamed Song 1001']);
    session.mockResolvedValue(viewerOf('MNL') as never);
    expect(await titleOf(1001)).toEqual(['Renamed Song 1001']);
    // And a second save is seen as well as the first.
    session.mockResolvedValue(editorOf('MNL') as never);
    await edit(1001, 'Renamed Again 1001');
    expect(await titleOf(1001)).toEqual(['Renamed Again 1001']);
  });

  it('shows an added song on the next read', async () => {
    expect(await titleOf(9000)).toEqual([]);
    const added = await request(() => addSong('0f7c1f0a-2b7e-4d55-9c3a-6c1f2a9b4e10', { title: 'Brand New Song 9000' }));
    expect(ok(added).song.id).toBe(9000);
    expect(ok(await request(() => readSongsPage({ find: 'brand new' }))).total).toBe(1);
  });

  it('does not let a read that began before the save put the old list back', async () => {
    let letGo = () => {};
    holdLibrary = new Promise<void>((resolve) => (letGo = resolve));
    const early = request(() => readSongsPage({ find: 'song 1001' }));
    while (!asked.includes(LIBRARY_READ)) await new Promise((resolve) => setImmediate(resolve));
    await edit(1001, 'Renamed Song 1001');
    letGo();
    // The read that was under way answers with what Rock held for it.
    expect(ok(await early).songs.map((song) => song.title)).toEqual(['Made Up Song 1001']);
    expect(await titleOf(1001)).toEqual(['Renamed Song 1001']);
  });

  it('reads the library once more and keeps the usage', async () => {
    await open();
    await edit(1001, 'Renamed Song 1001');
    reads = [];
    await open();
    expect(reads.map((read) => read.filter)).toEqual(['ContentChannelId eq 18']);
  });
});

describe('who gets what from one shared entry', () => {
  it('sends with a page sorted by usage the numbers of its own songs only', async () => {
    library(60, 60);
    const page = ok(await request(() => readSongsPage({ sort: 'most' })));
    expect(Object.keys(page.usage!).map(Number).sort()).toEqual(page.songs.map((song) => song.id).sort());
  });

  it('counts each person their own services', async () => {
    channels.push({ Id: 6000, Name: 'MNL Grow - Basics // December 12, 2026 // 2PM' });
    rows.push({ Id: 30000, ContentChannelId: 6000, Order: 1, Title: 'Worship' });
    values.push({ AttributeId: 10302, EntityId: 30000, Value: '1000' });

    const editor = await open();
    session.mockResolvedValue(growEditor as never);
    const growViewer = await open();
    session.mockResolvedValue(editorOf('MNL') as never);

    expect(growViewer.usage[1000]).not.toEqual(editor.usage[1000]);
    expect(await open()).toEqual(editor);
    expect(reads).toHaveLength(5);
    expect(grow).toHaveBeenCalledTimes(1);
  });
});

describe('the size of the entries, and a cache that cannot keep them', () => {
  it('keeps a library of 500 songs with long lyrics well under the limit', async () => {
    library(500, 3000, 24);
    await open();
    expect(cache.sizes().length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...cache.sizes())).toBeLessThan(SONGS_ENTRY_WARN_BYTES);
    expect(warned).not.toHaveBeenCalled();
  });

  it('logs the size and still answers when an entry is too large to store', async () => {
    library(500, 12, 90);
    const first = await open();
    expect(first.page.total).toBe(500);
    expect(warned).toHaveBeenCalledWith(expect.stringMatching(/v3-songs-library is \d+ bytes/));
    reads = [];
    expect(await open()).toEqual(first);
    // Not stored, so read again.
    expect(reads.map((read) => read.filter)).toEqual(['ContentChannelId eq 18']);
  });

  it('still answers when the cache is down', async () => {
    cache.broken = true;
    const { page, usage } = await open();
    expect(page.songs).toHaveLength(50);
    expect(usage[1000]).toMatchObject({ sung: 1 });
  });
});
