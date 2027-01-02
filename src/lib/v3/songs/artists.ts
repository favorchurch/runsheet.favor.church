/**
 * The artists of the song library (issue 793). A song holds them as one line of text, several names split by a
 * comma, a semicolon or a "|". What is there is shown: no name is corrected, and nothing is stored. Pure.
 */
import type { LibrarySong } from './types';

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
}

const collator = new Intl.Collator('en', { sensitivity: 'base' });

/** Every artist of the songs in use, A to Z, and last the songs with none. A song counts for each of its names. */
export function artistsOf(songs: ReadonlyArray<Pick<LibrarySong, 'artist' | 'archived'>>): Artist[] {
  const found = new Map<string, Map<string, number>>();
  let none = 0;
  for (const song of songs) {
    if (song.archived) continue;
    const names = artistNames(song.artist);
    if (!names.length) none += 1;
    for (const name of names) {
      const spellings = found.get(artistNorm(name)) ?? new Map<string, number>();
      found.set(artistNorm(name), spellings.set(name, (spellings.get(name) ?? 0) + 1));
    }
  }
  const artists = [...found.values()].map((spellings): Artist & { name: string } => {
    const [[name]] = [...spellings].sort(([a, n], [b, m]) => m - n || collator.compare(a, b));
    return { name, songs: [...spellings.values()].reduce((sum, count) => sum + count, 0) };
  });
  artists.sort((a, b) => collator.compare(a.name, b.name));
  return none ? [...artists, { name: null, songs: none }] : artists;
}
