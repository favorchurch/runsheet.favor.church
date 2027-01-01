/**
 * The library screen's rules (issue 669): what the address holds, which songs show and in what
 * order, and the counts in the menus. Pure.
 */
import { searchText, tempoOf, type TempoBand } from '@/lib/v3/songs/library';
import type { LibrarySong, MissingDetail, SongUsageSummary } from '@/lib/v3/songs/types';

export const SORTS = [
  ['az', 'Title, A to Z'],
  ['last', 'Last sung'],
  ['most', 'Most sung'],
  ['new', 'Newest in the library'],
] as const;
export type SongSort = (typeof SORTS)[number][0];

export const TEMPOS: ReadonlyArray<readonly [TempoBand, string, string]> = [
  ['slow', 'Slow', 'Slow, under 80'],
  ['mid', 'Mid', 'Mid, 80 to 120'],
  ['fast', 'Fast', 'Fast, over 120'],
  ['none', 'No BPM', 'No BPM'],
];

export const GAPS: readonly MissingDetail[] = ['artist', 'original key', 'BPM', 'time', 'CCLI', 'themes', 'lyrics'];

/** The order of the Key menu: the major keys, then the minor ones. */
const KEY_ORDER = 'C C# Db D Eb E F F# Gb G Ab A Bb B Cm C#m Dm D#m Ebm Em Fm F#m Gm G#m Abm Am Bbm Bm'.split(' ');

/** The Key filter's value for songs with no original key. */
export const NO_KEY = 'none';

export interface SongsAddress {
  find: string;
  key: string;
  tempo: TempoBand | '';
  theme: string;
  sort: SongSort;
  missing: MissingDetail | '';
  archived: boolean;
  /** The open song. */
  song: number | null;
}

export const EMPTY_ADDRESS: SongsAddress = { find: '', key: '', tempo: '', theme: '', sort: 'az', missing: '', archived: false, song: null };

const oneOf = <T extends string>(value: string | null, allowed: readonly T[]): T | undefined =>
  allowed.find((candidate) => candidate === value);

export function readSongsAddress(search: string): SongsAddress {
  const q = new URLSearchParams(search);
  const song = Number(q.get('song'));
  return {
    find: q.get('find') ?? '',
    key: q.get('key') ?? '',
    tempo: oneOf(q.get('tempo'), TEMPOS.map(([band]) => band)) ?? '',
    theme: q.get('theme') ?? '',
    sort: oneOf(q.get('sort'), SORTS.map(([sort]) => sort)) ?? 'az',
    missing: oneOf(q.get('missing'), GAPS) ?? '',
    archived: q.get('archived') === '1',
    song: Number.isSafeInteger(song) && song > 0 ? song : null,
  };
}

/** The same address with this view in its query. Other parameters stay. */
export function writeSongsAddress(href: string, address: SongsAddress): string {
  const url = new URL(href);
  const values: Record<keyof SongsAddress, string> = {
    find: address.find,
    key: address.key,
    tempo: address.tempo,
    theme: address.theme,
    sort: address.sort === 'az' ? '' : address.sort,
    missing: address.missing,
    archived: address.archived ? '1' : '',
    song: address.song === null ? '' : String(address.song),
  };
  for (const [name, value] of Object.entries(values)) {
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  }
  return url.pathname + url.search + url.hash;
}

export function sameAddress(a: SongsAddress, b: SongsAddress): boolean {
  return (Object.keys(EMPTY_ADDRESS) as Array<keyof SongsAddress>).every((name) => a[name] === b[name]);
}

/** What the person may filter by: without edit rights there is no Archived and no Missing. */
export function allowedAddress(address: SongsAddress, canEdit: boolean): SongsAddress {
  return canEdit ? address : { ...address, archived: false, missing: '' };
}

/** Anything narrowing the list: Sort is not one. */
export function isFiltering(address: SongsAddress): boolean {
  return Boolean(address.find.trim() || address.key || address.tempo || address.theme || address.missing || address.archived);
}

export const CLEARED: Partial<SongsAddress> = { find: '', key: '', tempo: '', theme: '', missing: '', archived: false };

export function emptyMessage(address: SongsAddress): string {
  const find = address.find.trim();
  if (address.archived && !find) return 'No archived songs.';
  return find ? `No songs match “${find}”.` : 'No songs match these filters.';
}

/** Phones type ’ and “ for ' and ", and Rock holds either: Find takes one for the other. */
const plain = (text: string) => text.normalize('NFC').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"');

/** What Find searches in each song, built once for all the typing. */
export function searchIndex(songs: readonly LibrarySong[], words: Record<number, string> = {}): Map<number, string> {
  return new Map(songs.map((song) => [song.id, plain(searchText(song, words[song.id]))]));
}

const collator = new Intl.Collator('en', { sensitivity: 'base' });
const byTitle = (a: LibrarySong, b: LibrarySong) => collator.compare(a.title, b.title) || a.id - b.id;

export type SongUsage = Record<number, SongUsageSummary>;

/** Last sung and most sung need the numbers: until they are read the list stays A to Z. */
export function appliedSort(sort: SongSort, usage: SongUsage | undefined): SongSort {
  return (sort === 'last' || sort === 'most') && !usage ? 'az' : sort;
}

function comparator(sort: SongSort, usage: SongUsage = {}): (a: LibrarySong, b: LibrarySong) => number {
  if (sort === 'last') return (a, b) => (usage[b.id]?.last?.date ?? '').localeCompare(usage[a.id]?.last?.date ?? '') || byTitle(a, b);
  if (sort === 'most') return (a, b) => (usage[b.id]?.sung ?? 0) - (usage[a.id]?.sung ?? 0) || byTitle(a, b);
  if (sort === 'new') return (a, b) => (b.added ?? '').localeCompare(a.added ?? '') || byTitle(a, b);
  return byTitle;
}

/** The rows of the list. `address` must already be the one this person may have (`allowedAddress`). */
export function visibleSongs(
  songs: readonly LibrarySong[],
  address: SongsAddress,
  index: ReadonlyMap<number, string>,
  usage: SongUsage | undefined,
): LibrarySong[] {
  const find = plain(address.find.trim().toLowerCase());
  return songs
    .filter(
      (song) =>
        song.archived === address.archived &&
        (!find || (index.get(song.id) ?? '').includes(find)) &&
        (!address.key || (address.key === NO_KEY ? !song.key : song.key === address.key)) &&
        (!address.tempo || tempoOf(song.bpm) === address.tempo) &&
        (!address.theme || song.themes.includes(address.theme)) &&
        (!address.missing || Boolean(song.missing?.includes(address.missing))),
    )
    .sort(comparator(appliedSort(address.sort, usage), usage));
}

export interface SongFacets {
  /** Keys in the library, in menu order, with how many songs have each. */
  keys: Array<[string, number]>;
  noKey: number;
  tempos: Record<TempoBand, number>;
  themes: Array<[string, number]>;
  missing: Record<MissingDetail, number>;
}

/** The counts in the menus, over the songs in use: archived ones are not counted. */
export function facetsOf(songs: readonly LibrarySong[]): SongFacets {
  const keys = new Map<string, number>();
  const themes = new Map<string, number>();
  const tempos: SongFacets['tempos'] = { slow: 0, mid: 0, fast: 0, none: 0 };
  const missing = Object.fromEntries(GAPS.map((gap) => [gap, 0])) as SongFacets['missing'];
  let noKey = 0;
  for (const song of songs) {
    if (song.archived) continue;
    if (song.key) keys.set(song.key, (keys.get(song.key) ?? 0) + 1);
    else noKey += 1;
    tempos[tempoOf(song.bpm)] += 1;
    for (const theme of song.themes) themes.set(theme, (themes.get(theme) ?? 0) + 1);
    for (const gap of song.missing ?? []) missing[gap] += 1;
  }
  const rank = (key: string) => {
    const at = KEY_ORDER.indexOf(key);
    return at < 0 ? KEY_ORDER.length : at;
  };
  return {
    keys: [...keys].sort(([a], [b]) => rank(a) - rank(b) || collator.compare(a, b)),
    noKey,
    tempos,
    themes: [...themes].sort(([a], [b]) => collator.compare(a, b)),
    missing,
  };
}
