/**
 * A song as its edit form holds it. Every detail is the text as Rock stores it: a stored value that would
 * fail a check is shown as it is.
 */
import { META_LABELS } from '@/lib/songParser';
import { themeList, type RockSongItem } from '@/lib/v3/songs/library';
import type { SheetMusicLink } from '@/types/Song';
import { analyze, effectiveFact, holdsAddress, sheetOccurrences, splitLines, videoLine } from './document';

export interface EditableSection {
  /** Empty for lyrics with no heading, which only the first section may be. */
  title: string;
  content: string;
}

export interface EditableSong {
  title: string;
  /** The songwriters. */
  artist: string;
  /** The band or performer, "Artist" on screen. */
  performer: string;
  /** The original key. */
  key: string;
  bpm: string;
  time: string;
  ccli: string;
  themes: string[];
  sections: EditableSection[];
  youtubeUrl: string;
  sheets: SheetMusicLink[];
}

export type SongDetail = keyof EditableSong;
/** Some details of a song: what a save carries, as loaded and as changed. */
export type SongChanges = Partial<EditableSong>;

export const emptySong = (): EditableSong => ({
  title: '',
  artist: '',
  performer: '',
  key: '',
  bpm: '',
  time: '',
  ccli: '',
  themes: [],
  sections: [],
  youtubeUrl: '',
  sheets: [],
});

export const SONG_DETAILS = Object.keys(emptySong()) as SongDetail[];

export function editableSong(item: Pick<RockSongItem, 'Title' | 'Content'>): EditableSong {
  const doc = analyze(splitLines(item.Content ?? ''));
  const fact = (labels: readonly string[]) => effectiveFact(doc, labels)?.value ?? '';
  const sheets = sheetOccurrences(doc).map(({ label, url }) => ({ label, url }));
  return normalizeSong({
    title: item.Title ?? '',
    artist: fact(META_LABELS.artist),
    performer: fact(META_LABELS.performer),
    key: fact(META_LABELS.key),
    bpm: fact(META_LABELS.bpm),
    time: fact(META_LABELS.time),
    ccli: fact(META_LABELS.ccli),
    themes: themeList(fact(META_LABELS.themes)),
    sections: doc.blocks.filter((block) => block.kind === 'lyrics').map(({ title, words }) => ({ title, content: words })),
    youtubeUrl: effectiveFact(doc, META_LABELS.youtubeUrl, holdsAddress)?.value ?? videoLine(doc)?.address ?? '',
    sheets,
  }) as EditableSong;
}

/** Lyrics as they are compared and written: one kind of line end, no outer space. */
export const normalizeWords = (text: string) => text.replace(/\r\n?|[\u{2028}\u{2029}]/gu, '\n').trim();

const NORMALIZE: { [K in SongDetail]?: (value: EditableSong[K]) => EditableSong[K] } = {
  themes: (themes) => themeList(themes.join(',')),
  sections: (sections) =>
    sections
      .map((section) => ({ title: section.title.trim(), content: normalizeWords(section.content) }))
      .filter((section) => section.title || section.content),
  sheets: (sheets) => {
    const links = sheets.map((sheet) => ({ label: sheet.label.trim(), url: sheet.url.trim() }));
    return links.filter((link, i) => links.findIndex((other) => other.url === link.url) === i);
  },
};

/** The details as they would be read back once saved: outer spaces and repeats gone. */
export function normalizeSong(song: SongChanges): SongChanges {
  return Object.fromEntries(
    SONG_DETAILS.filter((detail) => song[detail] !== undefined).map((detail) => {
      const value = song[detail]!;
      const normalize = NORMALIZE[detail] as ((value: unknown) => unknown) | undefined;
      return [detail, normalize ? normalize(value) : (value as string).trim()];
    }),
  );
}

export function sameDetail(detail: SongDetail, a: SongChanges, b: SongChanges): boolean {
  return JSON.stringify(normalizeSong({ [detail]: a[detail] })) === JSON.stringify(normalizeSong({ [detail]: b[detail] }));
}

/** The details of `next` that differ from `base`. */
export function changedDetails(base: SongChanges, next: SongChanges): SongDetail[] {
  return SONG_DETAILS.filter((detail) => next[detail] !== undefined && !sameDetail(detail, base, next));
}

const isText = (value: unknown) => typeof value === 'string';
const isListOf = (value: unknown, keys: string[]) =>
  Array.isArray(value) && value.every((entry) => entry && keys.every((key) => isText((entry as Record<string, unknown>)[key])));

const SHAPE: Partial<Record<SongDetail, (value: unknown) => boolean>> = {
  themes: (value) => Array.isArray(value) && value.every(isText),
  sections: (value) => isListOf(value, ['title', 'content']),
  sheets: (value) => isListOf(value, ['label', 'url']),
};

/** What a browser sent, as details of a song, or null when it is not that. */
export function asSongChanges(value: unknown): SongChanges | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
  const sound = entries.every(
    ([detail, entry]) => SONG_DETAILS.includes(detail as SongDetail) && (SHAPE[detail as SongDetail] ?? isText)(entry),
  );
  return sound ? (Object.fromEntries(entries) as SongChanges) : null;
}
