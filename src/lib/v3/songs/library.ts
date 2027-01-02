/**
 * The rules of the song library (issue 669): what a Rock song item says, what it lacks, which titles
 * are doubled, tempo bands and what Find searches. Pure.
 */
import { MARKDOWN_LINK, parseRockSongContent } from '@/lib/songParser';
import type { SongSection } from '@/types/Song';
import type { LibrarySong, MissingDetail, SongPage } from './types';

/** Rock's content channel of songs, one for all campuses. */
export const SONG_CHANNEL_ID = 18;
/** Rock's content channel type of that channel. */
export const SONG_CHANNEL_TYPE_ID = 8;
/** Rock's `ContentChannelItem.Status` of a song in use. Any other is archived. */
export const APPROVED_STATUS = 2;

export interface RockSongItem {
  Id: number;
  Title?: string | null;
  Content?: string | null;
  Status?: number | null;
  CreatedDateTime?: string | null;
  ModifiedDateTime?: string | null;
}

export type TempoBand = 'slow' | 'mid' | 'fast' | 'none';

/** Under 80 is slow, 80 to 120 mid, over 120 fast. A BPM that is no number has no band. */
export function tempoOf(bpm: string | undefined): TempoBand {
  const value = bpm?.trim() ? Number(bpm) : Number.NaN;
  if (!Number.isFinite(value)) return 'none';
  return value < 80 ? 'slow' : value <= 120 ? 'mid' : 'fast';
}

/** What two songs share when they are the same title: no brackets, case or punctuation. */
export function titleNorm(title: string): string {
  return title.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

/** The songs whose title is in the library more than once. Archived songs do not count. */
export function doubleIds(songs: ReadonlyArray<Pick<LibrarySong, 'id' | 'title' | 'archived'>>): Set<number> {
  const byTitle = new Map<string, number[]>();
  for (const song of songs) {
    const norm = titleNorm(song.title);
    if (song.archived || !norm) continue;
    byTitle.set(norm, [...(byTitle.get(norm) ?? []), song.id]);
  }
  return new Set([...byTitle.values()].filter((ids) => ids.length > 1).flat());
}

/** What Find searches, in lower case. `words` are the lyrics, from `wordsById`. */
export function searchText(song: Pick<LibrarySong, 'title' | 'artist' | 'performer' | 'ccli' | 'themes'>, words = ''): string {
  return [song.title, song.artist, song.ccli, song.themes.join(' '), words, song.performer].join(' ').toLowerCase();
}

const BARE_URL = /https?:\/\/\S+/g;

const withoutLinks = (text: string) => text.replace(MARKDOWN_LINK, '').replace(BARE_URL, '');
/** Whether a text says something besides links. */
export const hasWords = (text: string) => /[\p{L}\p{N}]/u.test(withoutLinks(text));

/** The sections that hold words: not one that is only chart or video links. */
function lyricSections(sections: SongSection[]): SongSection[] {
  return sections.filter((section) => hasWords(section.content));
}

export function themeList(themes: string | undefined): string[] {
  return [...new Set((themes ?? '').split(/[,;]/).map((theme) => theme.trim()).filter(Boolean))];
}

const dayOf = (stamp: string | null | undefined) => /^\d{4}-\d{2}-\d{2}/.exec(stamp ?? '')?.[0];

/** A Rock song item as its page shows it, with what it lacks. */
export function toSongPage(item: RockSongItem): SongPage {
  const details = parseRockSongContent({ Id: item.Id, Title: item.Title ?? '', Content: item.Content });
  const sections = lyricSections(details.sections);
  const themes = themeList(details.themes);
  const facts: Array<[MissingDetail, unknown]> = [
    ['artist', details.artist],
    ['original key', details.key],
    ['BPM', details.bpm],
    ['time', details.timeSignature],
    ['CCLI', details.ccli],
    ['themes', themes.length],
    ['lyrics', sections.length],
  ];
  return {
    id: item.Id,
    title: details.title.trim(),
    artist: details.artist || undefined,
    performer: details.performer || undefined,
    key: details.key || undefined,
    bpm: details.bpm || undefined,
    time: details.timeSignature || undefined,
    ccli: details.ccli || undefined,
    themes,
    added: dayOf(item.CreatedDateTime),
    changed: dayOf(item.ModifiedDateTime),
    archived: Number(item.Status) !== APPROVED_STATUS,
    missing: facts.filter(([, value]) => !value).map(([name]) => name),
    sections,
    sheets: details.sheetMusicLinks,
    youtubeUrl: details.youtubeUrl,
  };
}

const forReader = ({ missing: _missing, ...song }: SongPage): SongPage => song;

/**
 * The songs as this person may have them. Without edit rights there are no archived songs, no
 * missing details and no double marks.
 */
export function songsFor(items: readonly RockSongItem[], canEdit: boolean): SongPage[] {
  const songs = items.map(toSongPage);
  if (!canEdit) return songs.filter((song) => !song.archived).map(forReader);
  const doubles = doubleIds(songs);
  return songs.map((song) => (doubles.has(song.id) ? { ...song, double: true } : song));
}

/** One song as this person may open it. An archived one opens for everyone: services still show it. */
export function songFor(items: readonly RockSongItem[], songId: number, canEdit: boolean): SongPage | undefined {
  if (canEdit) return songsFor(items, true).find((song) => song.id === songId);
  const item = items.find((candidate) => candidate.Id === songId);
  return item && forReader(toSongPage(item));
}

/** A song without what only its page shows. */
export function toLibrarySong({ sections: _sections, sheets: _sheets, youtubeUrl: _youtube, changed: _changed, ...song }: SongPage): LibrarySong {
  return song;
}

/** The words of each song's lyrics by song id, as Find searches them. A song with no lyrics is not in it. */
export function wordsById(songs: ReadonlyArray<Pick<SongPage, 'id' | 'sections'>>): Record<number, string> {
  return Object.fromEntries(songs.map((song) => [song.id, lyricWords(song.sections)] as const).filter(([, words]) => words));
}

/** Every song's row and the words of its lyrics. Nothing in it depends on who asks: `query.ts` decides that. */
export interface ParsedLibrary {
  songs: LibrarySong[];
  words: Record<number, string>;
}

export function parseLibrary(items: readonly RockSongItem[]): ParsedLibrary {
  const pages = items.map(toSongPage);
  return { songs: pages.map(toLibrarySong), words: wordsById(pages) };
}

/** The words of the lyrics as one lower-case line, so a phrase is found across line ends. */
export function lyricWords(sections: SongSection[]): string {
  return sections
    .map((section) => withoutLinks(section.content))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
