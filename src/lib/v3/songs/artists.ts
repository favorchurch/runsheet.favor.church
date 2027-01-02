/**
 * The artists of the song library (issue 793). A song holds them as one line of text, several names split by a
 * comma, a semicolon or a "|". What is there is shown: no name is corrected, and nothing is stored. Pure.
 */
import type { LibrarySong, SongUsageSummary } from './types';

/** The address of the songs with no artist. No name holds a "|", so it is never one. */
export const NO_ARTIST = '|none';

/** One spelling for what differs in case, accents, spaces or punctuation alone: "Joe L. Barnes" and "Joe L Barnes". */
export function artistNorm(name: string): string {
  const bare = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  return bare.replace(/[^\p{L}\p{N}]+/gu, '') || bare.trim();
}

/** Each name of a song's artist line, once. */
export function artistNames(line: string | undefined): string[] {
  const names = new Map<string, string>();
  for (const part of (line ?? '').split(/[,|;]/)) {
    const name = part.trim();
    if (name && !names.has(artistNorm(name))) names.set(artistNorm(name), name);
  }
  return [...names.values()];
}

/** Whether a song is one of this artist's. `artist` is a name, or `NO_ARTIST`. */
export function byArtist(artist: string): (song: Pick<LibrarySong, 'artist'>) => boolean {
  if (artist === NO_ARTIST) return (song) => artistNames(song.artist).length === 0;
  const wanted = artistNorm(artist);
  return (song) => artistNames(song.artist).some((name) => artistNorm(name) === wanted);
}

export interface Artist {
  /** As most of the songs spell it. Null: the songs with no artist. */
  name: string | null;
  songs: number;
  /** The titles of a few of the songs, the one sung last first. Songs never sung come after, by title. */
  recent: string[];
  /** The first theme of the first of them. */
  theme?: string;
  /** When the first of them was sung last. Absent when it never was, or when that could not be read. */
  last?: SongUsageSummary['last'];
}

const collator = new Intl.Collator('en', { sensitivity: 'base' });

/** Every artist of the songs in use with their songs, A to Z, and last the songs with none. A song is under each of its names. */
export function artistsOf<S extends Pick<LibrarySong, 'artist' | 'archived'>>(songs: readonly S[]): Array<{ name: string | null; songs: S[] }> {
  const found = new Map<string, { spellings: Map<string, number>; songs: S[] }>();
  const none: S[] = [];
  for (const song of songs) {
    if (song.archived) continue;
    const names = artistNames(song.artist);
    if (!names.length) none.push(song);
    for (const name of names) {
      const artist = found.get(artistNorm(name)) ?? { spellings: new Map<string, number>(), songs: [] };
      found.set(artistNorm(name), artist);
      artist.spellings.set(name, (artist.spellings.get(name) ?? 0) + 1);
      artist.songs.push(song);
    }
  }
  const artists = [...found.values()].map(({ spellings, songs: theirs }) => {
    const [[name]] = [...spellings].sort(([a, n], [b, m]) => m - n || collator.compare(a, b));
    return { name, songs: theirs };
  });
  artists.sort((a, b) => collator.compare(a.name, b.name));
  return none.length ? [...artists, { name: null, songs: none }] : artists;
}

const RECENT = 3;
/** Many titles end in their CCLI number, which the song's own row and window show. A line of titles has no room for it. */
const shortTitle = (title: string) => title.replace(/\s*\(CCLI\s*#?\s*\d+\)/gi, '').trim() || title;

/** One artist as the list shows them. */
export function artistRow(
  { name, songs }: { name: string | null; songs: ReadonlyArray<Pick<LibrarySong, 'id' | 'title' | 'themes'>> },
  usage: Readonly<Record<number, SongUsageSummary>> = {},
): Artist {
  const date = (id: number) => usage[id]?.last?.date ?? '';
  const sorted = [...songs].sort((a, b) => date(b.id).localeCompare(date(a.id)) || collator.compare(a.title, b.title) || a.id - b.id);
  const first = sorted[0];
  const last = first && usage[first.id]?.last;
  return {
    name,
    songs: songs.length,
    recent: [...new Set(sorted.map((song) => shortTitle(song.title)))].slice(0, RECENT),
    ...(first?.themes[0] ? { theme: first.themes[0] } : {}),
    ...(last ? { last } : {}),
  };
}
