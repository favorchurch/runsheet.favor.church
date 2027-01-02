/**
 * The checks of a song, the same on the form and on the server. Only what changed is checked: a stored value
 * that breaks a check does not block saving something else.
 */
import { findYouTubeVideo, isSheetHeading, isVideoHeading, MARKDOWN_LINK } from '@/lib/songParser';
import { MAJOR_KEYS, MINOR_KEYS } from '@/lib/v3/songs/serviceKey';
import { hasWords } from '@/lib/v3/songs/library';
import type { SheetMusicLink } from '@/types/Song';
import { isFileLine } from './document';
import { normalizeSong, sameDetail, SONG_DETAILS, type EditableSection, type SongChanges, type SongDetail } from './model';

export type SongErrors = Partial<Record<SongDetail, string>>;

const KEYS: ReadonlySet<string> = new Set([...MAJOR_KEYS, ...MINOR_KEYS]);
const LINE_BREAK = /[\r\n\u{2028}\u{2029}]/u;
const ONE_LINE = 'Keep this on one line.';
const HTTPS = 'Start the link with https://';

const oneLine = (value: string) => (LINE_BREAK.test(value) ? ONE_LINE : undefined);

function checkVideo(url: string): string | undefined {
  if (!url) return undefined;
  if (!/^https:\/\//i.test(url)) return HTTPS;
  return findYouTubeVideo(url)?.url === url ? undefined : 'Use the link of one YouTube video.';
}

function checkSheet({ label, url }: SheetMusicLink): string | undefined {
  if (!label) return 'Give every file a name.';
  if (LINE_BREAK.test(label) || LINE_BREAK.test(url)) return ONE_LINE;
  if (/[[\]]/.test(label)) return 'A file name cannot hold [ or ].';
  if (!/^https:\/\/[^\s/]/i.test(url)) return HTTPS;
  const [link] = `[${label}](${url})`.matchAll(MARKDOWN_LINK);
  return /\s/.test(url) || link?.[2] !== url ? 'This link cannot be saved. Copy the link again.' : undefined;
}

/** A lyric line that would be read as a heading, a divider or a fact. */
const READ_AS_LAYOUT = /^\s*(##|---|\*\*.*?:\*\*)/m;

function checkSections(sections: EditableSection[], stored: EditableSection[]): string | undefined {
  for (const [at, { title, content }] of sections.entries()) {
    const was = stored.findIndex((section) => section.title === title && section.content === content);
    // Lyrics with no heading would run into the section before them.
    if (!title && at > 0 && was <= 0) return 'Give every section after the first a name.';
    if (was >= 0) continue;
    if (LINE_BREAK.test(title)) return 'Keep each section name on one line.';
    if (isSheetHeading(title) || isVideoHeading(title)) {
      return `“${title}” is the name of the files or the video. Pick another section name.`;
    }
    if (READ_AS_LAYOUT.test(content)) {
      return 'A line of lyrics cannot start with "##", "---" or "**Name:**". Change that line.';
    }
    if (content.split('\n').some(isFileLine)) return 'Put chart links with the files, not in the lyrics.';
    if (!title && !hasWords(content)) return 'Give this section a name or some words.';
  }
  return undefined;
}

/**
 * What is wrong with a song, by detail. With `base`, the values the form was loaded with, only the changed
 * details are checked; without it, every detail of a new song.
 */
export function checkSong(next: SongChanges, base?: SongChanges): SongErrors {
  const song = normalizeSong(next);
  const stored = normalizeSong(base ?? {});
  const checks: { [K in SongDetail]: (value: NonNullable<SongChanges[K]>) => string | undefined } = {
    title: (title) => (title ? oneLine(title) : 'Give the song a title.'),
    artist: oneLine,
    performer: oneLine,
    key: (key) => (!key || KEYS.has(key) ? undefined : 'Pick a key from the list.'),
    bpm: (bpm) =>
      !bpm || (/^\d+(\.\d+)?$/.test(bpm) && Number(bpm) >= 30 && Number(bpm) <= 300)
        ? undefined
        : 'A number from 30 to 300.',
    time: oneLine,
    ccli: (ccli) => (/^\d*$/.test(ccli) ? undefined : 'Digits only.'),
    themes: (themes) => themes.map(oneLine).find(Boolean),
    sections: (sections) => checkSections(sections, stored.sections ?? []),
    youtubeUrl: checkVideo,
    sheets: (sheets) =>
      sheets
        .filter((sheet) => !stored.sheets?.some((other) => other.label === sheet.label && other.url === sheet.url))
        .map(checkSheet)
        .find(Boolean),
  };
  const errors: SongErrors = {};
  for (const detail of SONG_DETAILS) {
    if (song[detail] === undefined || (base && sameDetail(detail, base, next))) continue;
    const error = (checks[detail] as (value: unknown) => string | undefined)(song[detail]);
    if (error) errors[detail] = error;
  }
  return errors;
}
