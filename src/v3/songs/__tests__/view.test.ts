import { describe, expect, it } from '@jest/globals';
import type { LibrarySong } from '@/lib/v3/songs/types';
import {
  allowedAddress,
  appliedSort,
  EMPTY_ADDRESS,
  emptyMessage,
  facetsOf,
  filtersOn,
  forEveryone,
  isFiltering,
  readSongsAddress,
  searchIndex,
  visibleSongs,
  writeSongsAddress,
  type SongsAddress,
  type SongUsage,
} from '../view';

const song = (id: number, over: Partial<LibrarySong> = {}): LibrarySong => ({ id, title: `Song ${id}`, themes: [], archived: false, ...over });

const SONGS = [
  song(1, { title: 'Bright Morning', artist: 'Harbor Street', key: 'A', bpm: '128', themes: ['Praise', 'Joy'], added: '2024-02-01', missing: ['CCLI'] }),
  song(2, { title: 'anchor deep', key: 'D', ccli: '7098821', themes: ['Hope'], added: '2026-05-01', missing: ['artist', 'BPM'] }),
  song(3, { title: 'Come and See', key: 'D', archived: true, bpm: '60' }),
  song(4, { title: 'Zion', bpm: '80', added: '2025-01-01', missing: ['artist', 'original key'] }),
];
const USAGE: SongUsage = {
  1: { sung: 9, coming: 0, last: { date: '2026-03-01', campus: 'MNL' } },
  2: { sung: 2, coming: 0, last: { date: '2026-11-01', campus: null } },
};

const at = (patch: Partial<SongsAddress> = {}) => ({ ...EMPTY_ADDRESS, ...patch });
const ids = (patch: Partial<SongsAddress>, usage: SongUsage | undefined = USAGE, words?: Record<number, string>) =>
  visibleSongs(SONGS, at(patch), searchIndex(SONGS, words), usage).map((s) => s.id);

describe('which songs show', () => {
  it('lists the songs in use by title, whatever the case, and the archived ones only when asked', () => {
    expect(ids({})).toEqual([2, 1, 4]);
    expect(ids({ archived: true })).toEqual([3]);
  });

  it.each([
    ['title', 'MORNING', [1]],
    ['artist', 'harbor', [1]],
    ['CCLI', '70988', [2]],
    ['themes', 'hope', [2]],
    ['lyrics', 'harbour wall', [4]],
  ])('finds by %s', (_field, find, expected) => {
    expect(ids({ find }, USAGE, { 4: 'first light over the harbour wall' })).toEqual(expected);
  });

  it('filters by key, no key, tempo, theme and what is missing', () => {
    expect(ids({ key: 'D' })).toEqual([2]);
    expect(ids({ key: 'none' })).toEqual([4]);
    expect(ids({ tempo: 'mid' })).toEqual([4]);
    expect(ids({ tempo: 'fast' })).toEqual([1]);
    expect(ids({ tempo: 'none' })).toEqual([2]);
    expect(ids({ theme: 'Joy' })).toEqual([1]);
    expect(ids({ missing: 'artist' })).toEqual([2, 4]);
    expect(ids({ missing: 'artist', key: 'D' })).toEqual([2]);
  });

  it('sorts by last sung, most sung and newest, never sung last', () => {
    expect(ids({ sort: 'last' })).toEqual([2, 1, 4]);
    expect(ids({ sort: 'most' })).toEqual([1, 2, 4]);
    expect(ids({ sort: 'new' })).toEqual([2, 4, 1]);
  });

  it('keeps title order for the sorts that need numbers until they are read', () => {
    for (const sort of ['last', 'most'] as const) {
      expect(visibleSongs(SONGS, at({ sort }), searchIndex(SONGS), undefined).map((s) => s.id)).toEqual([2, 1, 4]);
      expect(appliedSort(sort, undefined)).toBe('az');
      expect(appliedSort(sort, {})).toBe(sort);
    }
    expect(appliedSort('new', undefined)).toBe('new');
  });

  it('counts the menus over the songs in use, keys in musical order', () => {
    const facets = facetsOf(SONGS);
    expect(facets.keys).toEqual([['D', 1], ['A', 1]]);
    expect(facets.noKey).toBe(1);
    expect(facets.tempos).toEqual({ slow: 0, mid: 1, fast: 1, none: 1 });
    expect(facets.themes).toEqual([['Hope', 1], ['Joy', 1], ['Praise', 1]]);
    expect(facets.missing).toMatchObject({ artist: 2, BPM: 1, CCLI: 1, lyrics: 0 });
  });
});

describe('how many filters are on', () => {
  const ALL: Partial<SongsAddress> = { key: 'G', tempo: 'slow', theme: 'Joy', missing: 'BPM', archived: true };
  it('counts each filter, and not Find or Sort', () => {
    for (const [name, value] of Object.entries(ALL)) expect([name, filtersOn(at({ [name]: value }))]).toEqual([name, 1]);
    expect(filtersOn(at(ALL))).toBe(5);
    expect(filtersOn(at({ find: 'a', sort: 'most' }))).toBe(0);
  });
});

describe('what everyone may see', () => {
  const song = (id: number, title: string, over: Partial<LibrarySong> = {}): LibrarySong => ({ id, title, themes: [], archived: false, ...over });
  it('keeps for everyone no archived song and no mark for editors', () => {
    expect(forEveryone([song(1, 'Hope', { double: true, missing: ['BPM'] }), song(2, 'Old', { archived: true })])).toEqual([song(1, 'Hope')]);
  });
});

describe('the form in the address', () => {
  it.each([
    ['?song=1004&edit=1', { song: 1004, form: 'edit' }],
    ['?new=1', { song: null, form: 'new' }],
    ['?new=1&song=1004&edit=1', { song: null, form: 'new' }],
    ['?edit=1', { song: null, form: '' }],
    ['?song=abc&edit=1', { song: null, form: '' }],
    ['?song=1004&edit=yes', { song: 1004, form: '' }],
  ])('reads %s', (search, expected) => expect(readSongsAddress(search)).toMatchObject(expected));

  it('writes one of the two and takes both off', () => {
    const at = (form: SongsAddress['form'], song: number | null) => writeSongsAddress('https://x.test/songs?edit=1&new=1&key=G', { ...EMPTY_ADDRESS, key: 'G', song, form });
    expect(at('edit', 7)).toBe('/songs?edit=1&key=G&song=7');
    expect(at('new', null)).toBe('/songs?new=1&key=G');
    expect(at('', 7)).toBe('/songs?key=G&song=7');
  });
});

describe('the address', () => {
  it('reads every filter, the sort and the open song', () => {
    expect(readSongsAddress('?find=grace&key=G&tempo=slow&theme=Joy&sort=most&missing=original+key&archived=1&song=1004')).toEqual({
      view: 'songs',
      artist: '',
      find: 'grace',
      key: 'G',
      tempo: 'slow',
      theme: 'Joy',
      sort: 'most',
      missing: 'original key',
      archived: true,
      page: 1,
      song: 1004,
      form: '',
    });
  });

  it('holds the list of artists, or the songs of one, and a song is open over songs alone', () => {
    expect(readSongsAddress('?view=songwriters&find=ana&page=2')).toMatchObject({ view: 'artists', artist: '', find: 'ana', page: 2 });
    expect(readSongsAddress('?view=songwriters&songwriter=Ana+Cruz')).toMatchObject({ view: 'songs', artist: 'Ana Cruz' });
    expect(readSongsAddress('?view=songwriters&song=7')).toMatchObject({ view: 'songs', song: 7 });
    expect(writeSongsAddress('https://x.test/songs?key=G', at({ view: 'artists' }))).toBe('/songs?view=songwriters');
    expect(writeSongsAddress('https://x.test/songs?view=songwriters', at({ artist: 'Ana & Ben' }))).toBe('/songs?songwriter=Ana+%26+Ben');
  });

  it('ignores values it does not know', () => {
    expect(readSongsAddress('?tempo=quick&sort=oldest&missing=hair&archived=yes&song=-2')).toEqual(EMPTY_ADDRESS);
    expect(readSongsAddress('?song=abc').song).toBeNull();
  });

  it('writes the view and leaves other parameters, with no default in it', () => {
    const address = at({ find: 'you are', key: 'F#m', archived: true, song: 7 });
    const written = writeSongsAddress('https://x.test/songs?from=home&sort=last&theme=Joy', address);
    expect(written).toBe('/songs?from=home&find=you+are&key=F%23m&archived=1&song=7');
    expect(readSongsAddress(written.slice('/songs'.length))).toEqual(address);
  });

  it('holds the page from the second on, and takes what is no page for the first', () => {
    expect(readSongsAddress('?page=3').page).toBe(3);
    for (const search of ['', '?page=1', '?page=0', '?page=-2', '?page=2.5', '?page=two']) expect(readSongsAddress(search).page).toBe(1);
    expect(writeSongsAddress('https://x.test/songs', at({ page: 3 }))).toBe('/songs?page=3');
    expect(writeSongsAddress('https://x.test/songs?page=3', at())).toBe('/songs');
  });

  it('gives a reader no Archived and no Missing', () => {
    const asked = at({ archived: true, missing: 'BPM', key: 'D' });
    expect(allowedAddress(asked, false)).toEqual(at({ key: 'D' }));
    expect(allowedAddress(asked, true)).toEqual(asked);
  });

  it('calls Find and the filters filtering, and Sort not', () => {
    expect(isFiltering(at({ sort: 'most', find: '  ' }))).toBe(false);
    expect(isFiltering(at({ archived: true }))).toBe(true);
    expect(isFiltering(at({ find: 'a' }))).toBe(true);
  });

  it('says what found nothing', () => {
    expect(emptyMessage(at({ find: 'zzz' }))).toBe('No songs match “zzz”.');
    expect(emptyMessage(at({ key: 'G' }))).toBe('No songs match these filters.');
    expect(emptyMessage(at({ archived: true }))).toBe('No archived songs.');
    expect(emptyMessage(at({ archived: true, find: 'x' }))).toBe('No songs match “x”.');
  });
});
