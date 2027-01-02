/**
 * A page from the server against what the Songs screen lists today: the same songs, order, total and counts,
 * over the whole of a made-up library.
 */
import { describe, expect, it } from '@jest/globals';
import {
  allowedAddress,
  appliedSort,
  EMPTY_ADDRESS,
  facetsOf,
  searchIndex,
  visibleSongs,
  type SongsAddress,
  type SongUsage,
} from '@/v3/songs/view';
import { parseLibrary, songsFor, toLibrarySong, wordsById, type RockSongItem } from './library';
import { letterOf } from './letters';
import { asSongsQuery, PAGE_SIZE, pageOfSongs, twinOf, usageOfSongs } from './query';
import type { SongsQuery } from './types';

const pick = <T>(list: readonly T[], i: number) => list[i % list.length];

/** Made-up songs with ties in title, every kind of gap, doubles, archived ones and curly quotes. */
const ITEMS: RockSongItem[] = Array.from({ length: 173 }, (_, i) => {
  const title = i % 9 === 0 ? 'Same Title' : i % 13 === 0 ? 'same title (Live)' : i % 7 === 0 ? `It’s Morning ${i}` : `Lantern ${(i * 37) % 101}`;
  const lines = [
    i % 5 ? `**Artist:** ${pick(['Northfield Collective', 'Quiet Harbor', 'Café Choir'], i)}` : '',
    i % 4 ? `**Key:** ${pick(['G', 'C', 'Bbm', 'F#', 'open'], i)}` : '',
    i % 3 ? `**BPM:** ${pick(['72', '80', '120', '121', 'fast'], i)}` : '',
    i % 6 ? '**Time:** 4/4' : '',
    i % 8 ? `**CCLI:** ${7104000 + i}` : '',
    i % 2 ? `**Themes:** ${pick(['Trust', 'Thanksgiving, Trust', 'Rest; Hope'], i)}` : '',
    i % 10 ? `---\n## Verse 1\nPaper lanterns over water ${i}\nWe won’t be moved` : '',
  ];
  return {
    Id: 1000 + ((i * 59) % 173),
    Title: title,
    Content: lines.filter(Boolean).join('\n'),
    Status: i % 11 === 0 ? 1 : 2,
    CreatedDateTime: i % 12 ? `2025-${String(1 + (i % 9)).padStart(2, '0')}-04T10:00:00` : null,
  };
});

const USAGE: SongUsage = Object.fromEntries(
  ITEMS.filter((_, i) => i % 3 === 0).map((item, i) => [
    item.Id,
    { sung: i % 4, coming: i % 2, ...(i % 5 ? { last: { date: `2026-${String(1 + (i % 11)).padStart(2, '0')}-06`, campus: 'MNL' as const } } : {}) },
  ]),
);

/** What the screen does today: the list and the words as the actions give them, filtered in the browser. */
function today(canEdit: boolean, query: SongsQuery, usage?: SongUsage) {
  const pages = songsFor(ITEMS, canEdit);
  const songs = pages.map(toLibrarySong);
  const address = allowedAddress({ ...EMPTY_ADDRESS, ...(query as Partial<SongsAddress>) }, canEdit);
  const rows = visibleSongs(songs, address, searchIndex(songs, wordsById(pages)), usage);
  return { rows, facets: facetsOf(songs), sort: appliedSort(address.sort, usage), songCount: songs.filter((song) => !song.archived).length };
}

/** As it comes out of the cache: JSON. */
const library = JSON.parse(JSON.stringify(parseLibrary(ITEMS))) as ReturnType<typeof parseLibrary>;

function everyPage(canEdit: boolean, query: SongsQuery, usage?: SongUsage) {
  const first = pageOfSongs(library, asSongsQuery(query), canEdit, usage);
  const rest = Array.from({ length: first.pages - 1 }, (_, i) => pageOfSongs(library, asSongsQuery({ ...query, page: i + 2 }), canEdit, usage));
  return { first, all: [first, ...rest] };
}

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Every combination of these values. */
const combine = (axes: { [K in keyof SongsQuery]: ReadonlyArray<SongsQuery[K]> }) =>
  Object.entries(axes).reduce<SongsQuery[]>(
    (queries, [name, values]) => queries.flatMap((query) => (values as unknown[]).map((value) => ({ ...query, [name]: value }))),
    [{}],
  );

describe.each([
  ['an editor', true],
  ['a reader', false],
])('the pages %s gets', (_who, canEdit) => {
  const check = (queries: SongsQuery[], usage?: SongUsage) => {
    for (const query of queries) {
      const was = today(canEdit, query, usage);
      const { first, all } = everyPage(canEdit, query, usage);
      expect({ query, rows: plain(all.flatMap((page) => page.songs)) }).toEqual({ query, rows: plain(was.rows) });
      expect(first).toMatchObject({ total: was.rows.length, sort: was.sort, songCount: was.songCount, facets: was.facets });
      expect(first.pages).toBe(Math.max(1, Math.ceil(was.rows.length / PAGE_SIZE)));
      expect(all.map((page) => page.page)).toEqual(all.map((_, i) => i + 1));
      expect(all.slice(0, -1).every((page) => page.songs.length === PAGE_SIZE)).toBe(true);
    }
  };

  it('are the whole list, cut in fifties, in all four orders', () => {
    check(combine({ sort: ['az', 'last', 'most', 'new'] }), USAGE);
    expect(everyPage(canEdit, {}).first.pages).toBeGreaterThan(2);
  });

  it('search titles, artists, CCLI numbers, themes and lyrics', () => {
    // The second café is typed with the accent apart from its letter.
    const apart = `cafe${String.fromCharCode(0x301)}`;
    const finds = ['lantern', '  Quiet HARBOR ', 'café', apart, '71040', 'thanksgiving', 'lanterns over water', "won't", "it's", 'no such words', ''];
    check(combine({ find: finds, archived: [false, true] }));
    // Not vacuous: a lyric and a curly quote are found.
    expect(everyPage(canEdit, { find: "won't" }).first.total).toBeGreaterThan(PAGE_SIZE);
  });

  it('filter by key, tempo, theme, missing and archived, together with a search and a sort', () => {
    check(
      combine({
        find: ['', 'lantern'],
        key: ['', 'G', 'none', 'no such key'],
        tempo: ['', 'slow', 'mid', 'fast', 'none'],
        theme: ['', 'Trust'],
        sort: ['az', 'most'],
        missing: ['', 'BPM'],
        archived: [false, true],
      }),
      USAGE,
    );
  });

  it('stay A to Z when a sort by usage has no usage', () => {
    check(combine({ sort: ['last', 'most'] }));
  });

  it('give a page past the end as the last one', () => {
    const { first } = everyPage(canEdit, {});
    for (const page of [first.pages + 1, 1e9, Infinity]) {
      expect(pageOfSongs(library, asSongsQuery({ page }), canEdit).page).toBe(first.pages);
    }
    expect(pageOfSongs(library, asSongsQuery({ find: 'no such words', page: 7 }), canEdit)).toMatchObject({ page: 1, pages: 1, total: 0, songs: [] });
  });
});

it('says where each letter starts over every page, and only of a list by title', () => {
  const asked = (query: object, usage?: SongUsage) => pageOfSongs(library, asSongsQuery(query), true, usage);
  const { all } = everyPage(true, {});
  const rows = all.flatMap((page) => page.songs);
  const { letters } = asked({ page: 2 });
  expect(letters!.length).toBeGreaterThan(2);
  for (const [letter, at] of letters!) {
    expect(letterOf(rows[at].title)).toBe(letter);
    expect(rows.slice(0, at).some((song) => letterOf(song.title) === letter)).toBe(false);
  }
  expect(asked({ sort: 'new' })).not.toHaveProperty('letters');
  expect(asked({ sort: 'most' }, USAGE)).not.toHaveProperty('letters');
  expect(asked({ sort: 'most' })).toHaveProperty('letters');
  expect(asked({ find: 'no such words' }).letters).toEqual([]);
});

describe('a reader', () => {
  const archived = new Set(ITEMS.filter((item) => item.Status === 1).map((item) => item.Id));

  it('gets no archived song, no mark and no lyric, whatever is asked', () => {
    for (const query of combine({ find: ['', 'lantern'], archived: [false, true], missing: ['', 'BPM', 'lyrics'] })) {
      const { first, all } = everyPage(false, query);
      const rows = all.flatMap((page) => page.songs);
      expect(rows.some((song) => archived.has(song.id))).toBe(false);
      expect(rows.some((song) => 'missing' in song || 'double' in song)).toBe(false);
      expect(JSON.stringify(all)).not.toContain('Paper lanterns');
      expect(Object.values(first.facets.missing)).toEqual(Array(7).fill(0));
      expect(first.total).toBe(today(false, { ...query, archived: false, missing: '' }).rows.length);
    }
  });

  it('gets counts that leave archived songs out', () => {
    const inUse = songsFor(ITEMS, false).length;
    expect(inUse).toBe(ITEMS.length - archived.size);
    expect(pageOfSongs(library, asSongsQuery({}), false)).toMatchObject({ total: inUse, songCount: inUse });
  });
});

describe('asSongsQuery', () => {
  const none = { artist: '', find: '', key: '', tempo: '', theme: '', sort: 'az', missing: '', archived: false, page: 1 };

  it.each([undefined, null, 7, 'find=x', []])('reads %p as no query', (raw) => {
    expect(asSongsQuery(raw)).toEqual(none);
  });

  it('leaves out what it does not know', () => {
    const raw = { find: 5, key: ['G'], tempo: 'quick', theme: {}, sort: 'oldest', missing: 'Status', archived: 'yes', page: {}, song: 4 };
    expect(asSongsQuery(raw)).toEqual(none);
  });

  it.each([
    [0, 1],
    [-3, 1],
    [Number.NaN, 1],
    ['two', 1],
    [2.9, 2],
    ['3', 3],
  ])('reads page %p as %p', (page, read) => {
    expect(asSongsQuery({ page }).page).toBe(read);
  });

  it('cuts a very long search text', () => {
    expect(asSongsQuery({ find: 'a'.repeat(1_000_000), theme: 'b'.repeat(5_000) })).toMatchObject({
      find: 'a'.repeat(1000),
      theme: 'b'.repeat(200),
    });
  });
});

describe('twinOf', () => {
  const songs = parseLibrary([
    { Id: 1, Title: 'Put Away', Status: 1 },
    { Id: 2, Title: 'Unfailing (Live)', Status: 2, Content: '**Artist:** Quiet Harbor\n**Key:** G\n---\n## Verse 1\nWords' },
    { Id: 3, Title: 'Unfailing', Status: 2 },
  ]).songs;

  it('finds the first song in use with the title, and gives only what the note shows', () => {
    expect(twinOf(songs, '  UNFAILING! ')).toEqual({ id: 2, title: 'Unfailing (Live)', artist: 'Quiet Harbor', key: 'G' });
  });

  it.each(['Put Away', 'Unfail', '', '( )', undefined, 7])('finds nothing for %p', (title) => {
    expect(twinOf(songs, title)).toBeUndefined();
  });
});

it('usageOfSongs gives the numbers of the songs asked for that have any', () => {
  const usage: SongUsage = { 1: { sung: 2, coming: 0 }, 2: { sung: 1, coming: 1 } };
  expect(usageOfSongs(usage, [2, 3])).toEqual({ 2: { sung: 1, coming: 1 } });
});
