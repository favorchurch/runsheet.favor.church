/**
 * One page of the library (issue 669), for the server. What shows, in what order and with which counts is
 * decided by the rules of the Songs screen (src/v3/songs/view.ts), applied here to the whole library, so a
 * page is a slice of exactly what the screen would list. Pure.
 */
import {
  allowedAddress,
  appliedSort,
  ARTISTS,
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
import { artistNorm, artistRow, artistsOf } from './artists';
import { letterPlaces } from './letters';
import { doubleIds, titleNorm, type ParsedLibrary } from './library';
import type { ArtistsQuery, LibrarySong, SongsQuery } from './types';

export const PAGE_SIZE = 50;

/* Far longer than anything typed: a longer text is cut, so that a request cannot make the server work for long. */
const FIND_MAX = 1000;
const NAME_MAX = 200;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined => allowed.find((candidate) => candidate === value);

const pageNumber = (value: unknown) => {
  const page = typeof value === 'number' || typeof value === 'string' ? Math.floor(Number(value)) : 1;
  return page >= 1 ? page : 1;
};
const fieldsOf = (raw: unknown) => (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

/** The rows of one page, and which of how many it is. */
function cut<T>(rows: readonly T[], wanted: number) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(wanted, pages);
  return { rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: rows.length, page, pages };
}

/** A request as it came, made safe: what is not understood is left out, and a page that is no number is 1. */
export function asSongsQuery(raw: unknown): Required<SongsQuery> {
  const asked = fieldsOf(raw);
  return {
    artist: text(asked.artist, FIND_MAX),
    find: text(asked.find, FIND_MAX),
    key: text(asked.key, NAME_MAX),
    tempo: oneOf(asked.tempo, TEMPOS.map(([band]) => band)) ?? '',
    theme: text(asked.theme, NAME_MAX),
    sort: oneOf(asked.sort, SORTS.map(([sort]) => sort)) ?? 'az',
    missing: oneOf(asked.missing, GAPS) ?? '',
    archived: asked.archived === true,
    page: pageNumber(asked.page),
  };
}

export function asArtistsQuery(raw: unknown): Required<ArtistsQuery> {
  const asked = fieldsOf(raw);
  return { find: text(asked.find, FIND_MAX), page: pageNumber(asked.page) };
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
  const { rows: shown, ...of } = cut(rows, wanted);
  const sort = appliedSort(address.sort, usage);
  return {
    songs: shown,
    ...of,
    songCount: seen.filter((song) => !song.archived).length,
    facets: facetsOf(seen),
    sort,
    ...(sort === 'az' ? { letters: letterPlaces(rows.map((song) => song.title)) } : {}),
  };
}

/**
 * Archived songs are not counted for anyone, so it is the same list for every person. Which songs were sung last
 * is of the services this person may see: `usage`.
 */
export function pageOfArtists({ songs }: Pick<ParsedLibrary, 'songs'>, { find, page }: Required<ArtistsQuery>, usage?: SongUsage) {
  const all = artistsOf(songs);
  const wanted = find.trim() ? artistNorm(find) : '';
  const found = wanted ? all.filter(({ name }) => artistNorm(name ?? ARTISTS.none).includes(wanted)) : all;
  const { rows, ...of } = cut(found, page);
  return {
    artists: rows.map((artist) => artistRow(artist, usage)),
    ...of,
    artistCount: all.filter(({ name }) => name !== null).length,
    letters: letterPlaces(found.map(({ name }) => name)),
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
