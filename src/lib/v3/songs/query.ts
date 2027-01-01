/**
 * One page of the library (issue 669), for the server. What shows, in what order and with which counts is
 * decided by the rules of the Songs screen (src/v3/songs/view.ts), applied here to the whole library, so a
 * page is a slice of exactly what the screen would list. Pure.
 */
import {
  allowedAddress,
  appliedSort,
  EMPTY_ADDRESS,
  facetsOf,
  forEveryone,
  GAPS,
  searchIndex,
  SORTS,
  TEMPOS,
  visibleSongs,
  type SongUsage,
} from '@/v3/songs/view';
import { doubleIds, titleNorm, type ParsedLibrary } from './library';
import type { LibrarySong, SongsQuery } from './types';

export const PAGE_SIZE = 50;

/* Far longer than anything typed: a longer text is cut, so that a request cannot make the server work for long. */
const FIND_MAX = 1000;
const NAME_MAX = 200;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined => allowed.find((candidate) => candidate === value);

/** A request as it came, made safe: what is not understood is left out, and a page that is no number is 1. */
export function asSongsQuery(raw: unknown): Required<SongsQuery> {
  const asked = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const page = typeof asked.page === 'number' || typeof asked.page === 'string' ? Math.floor(Number(asked.page)) : 1;
  return {
    find: text(asked.find, FIND_MAX),
    key: text(asked.key, NAME_MAX),
    tempo: oneOf(asked.tempo, TEMPOS.map(([band]) => band)) ?? '',
    theme: text(asked.theme, NAME_MAX),
    sort: oneOf(asked.sort, SORTS.map(([sort]) => sort)) ?? 'az',
    missing: oneOf(asked.missing, GAPS) ?? '',
    archived: asked.archived === true,
    page: page >= 1 ? page : 1,
  };
}

/** The library as this person may have it, with the marks `songsFor` gives: see library.ts. */
function asSeen(songs: readonly LibrarySong[], canEdit: boolean): readonly LibrarySong[] {
  if (!canEdit) return forEveryone(songs);
  const doubles = doubleIds(songs);
  return songs.map((song) => (doubles.has(song.id) ? { ...song, double: true as const } : song));
}

export function pageOfSongs({ songs, words }: ParsedLibrary, asked: Required<SongsQuery>, canEdit: boolean, usage?: SongUsage) {
  const seen = asSeen(songs, canEdit);
  const { page: wanted, ...filters } = asked;
  const address = allowedAddress({ ...EMPTY_ADDRESS, ...filters }, canEdit);
  const rows = visibleSongs(seen, address, searchIndex(seen, words), usage);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(wanted, pages);
  return {
    songs: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: rows.length,
    page,
    pages,
    songCount: seen.filter((song) => !song.archived).length,
    facets: facetsOf(seen),
    sort: appliedSort(address.sort, usage),
  };
}

/** The numbers of these songs alone. A song that was never sung and is not coming has none. */
export function usageOfSongs(usage: SongUsage, songIds: readonly number[]): SongUsage {
  return Object.fromEntries(songIds.flatMap((id) => (usage[id] ? [[id, usage[id]]] : [])));
}

/** The first song in use with this title: brackets, case and punctuation aside. */
export function twinOf(songs: readonly LibrarySong[], title: unknown) {
  const norm = titleNorm(text(title, NAME_MAX));
  const twin = norm ? songs.find((song) => !song.archived && titleNorm(song.title) === norm) : undefined;
  return twin && { id: twin.id, title: twin.title, artist: twin.artist, key: twin.key };
}
