/** The edit form's own rules (issue 669): its draft of a song, a pasted song, and where an error stands. Pure. */
import {
  checkSong,
  type EditableSection,
  type EditableSong,
  type SongChanges,
  type SongDetail,
  type SongErrors,
} from '@/lib/v3/songs/edit';
import type { SheetMusicLink } from '@/types/Song';

export const TIMES = ['4/4', '3/4', '6/8', '12/8', '2/4'];
export const SECTION_NAMES = ['Verse 1', 'Verse 2', 'Verse 3', 'Pre-chorus', 'Chorus', 'Bridge', 'Tag', 'Intro', 'Outro'];

/** A row keeps its id while it is moved and typed in. */
type Row<T> = T & { id: string };
/** `offered` is the name the form gave it: with that name and no words it is not part of the song yet. */
export type DraftSection = Row<EditableSection & { offered?: string }>;
export type DraftSheet = Row<SheetMusicLink>;
export interface Draft extends EditableSong {
  sections: DraftSection[];
  sheets: DraftSheet[];
}

let made = 0;
export const newRow = <T extends object>(row: T): Row<T> => ({ ...row, id: `row-${(made += 1)}` });

/** An empty section to type in. */
export const offeredSection = (title: string): DraftSection => newRow({ title, content: '', offered: title });

/** The song as the form starts with it: one without lyrics has an empty Verse 1 to type in. */
export function toDraft(song: EditableSong): Draft {
  const sections = song.sections.length ? song.sections.map((section) => newRow(section)) : [offeredSection(SECTION_NAMES[0])];
  return { ...song, sections, sheets: song.sheets.map((sheet) => newRow(sheet)) };
}

const keptSections = (draft: Draft) => draft.sections.filter((section) => section.content.trim() || section.title !== section.offered);

export function fromDraft(draft: Draft): EditableSong {
  return {
    ...draft,
    sections: keptSections(draft).map(({ title, content }) => ({ title, content })),
    sheets: draft.sheets.map(({ label, url }) => ({ label, url })),
  };
}

/** What the form holds, to tell whether anything was changed since it opened. */
export const draftText = (draft: Draft) => JSON.stringify(draft, (name, value) => (name === 'id' || name === 'offered' ? undefined : value));

const SECTION_LINE = /^\s*\[?((verse|chorus|bridge|pre-?chorus|tag|intro|outro)( ?\d+)?)\]?:?\s*$/i;

/**
 * A whole song, split at its Verse, Chorus and Bridge lines, or null when it has fewer than two. Words before
 * the first such line go under `name`, so nothing pasted is lost.
 */
export function splitLyrics(text: string, name: string): EditableSection[] | null {
  const lines = text.replace(/\r\n?|[\u{2028}\u{2029}]/gu, '\n').split('\n');
  if (lines.filter((line) => SECTION_LINE.test(line)).length < 2) return null;
  const parts: Array<{ title: string; lines: string[] }> = [{ title: name, lines: [] }];
  for (const line of lines) {
    const title = SECTION_LINE.exec(line)?.[1];
    if (title) parts.push({ title: title[0].toUpperCase() + title.slice(1).toLowerCase(), lines: [] });
    else parts[parts.length - 1].lines.push(line);
  }
  return parts
    .map((part) => ({ title: part.title, content: part.lines.join('\n').trim() }))
    .filter((part, i) => i > 0 || part.content);
}

/** An error at one row: at its name, or at its address or words. */
export interface RowError {
  at: 'name' | 'value';
  error: string;
}

export interface DraftErrors {
  fields: SongErrors;
  /** By row id, for chord sheets and sections. */
  rows: Record<string, RowError>;
}

export const NO_ERRORS: DraftErrors = { fields: {}, rows: {} };
export const hasErrors = ({ fields, rows }: DraftErrors) => Object.keys(fields).length + Object.keys(rows).length > 0;

/** The checks of the server, each error at its field. A new song is checked whole, a stored one where it changed. */
export function checkDraft(draft: Draft, base: EditableSong, isNew: boolean): DraftErrors {
  const stored = isNew ? undefined : base;
  const { sheets, sections, ...fields } = checkSong(fromDraft(draft), stored);
  const rows: DraftErrors['rows'] = {};
  const addresses = draft.sheets.map((sheet) => sheet.url.trim());
  draft.sheets.forEach(({ id, url }, i) => {
    // Saved, only the first of them would be left.
    if (url.trim() && addresses.indexOf(url.trim()) < i) rows[id] = { at: 'value', error: 'This link is already in the list.' };
  });
  if (sheets) {
    const check = (sheet: SheetMusicLink) => checkSong({ sheets: [sheet] }, { sheets: stored?.sheets ?? [] }).sheets;
    for (const { id, label, url } of draft.sheets) {
      const error = check({ label, url });
      // With a good name the same error remains only when the address is what is wrong.
      if (error) rows[id] = { at: check({ label: 'Name', url }) === error ? 'value' : 'name', error };
    }
  }
  if (sections) {
    const kept = keptSections(draft);
    const check = (upTo: EditableSection[]) =>
      checkSong({ sections: upTo.map(({ title, content }) => ({ title, content })) }, { sections: stored?.sections ?? [] }).sections;
    const at = kept.findIndex((_, i) => check(kept.slice(0, i + 1)));
    const row = kept[Math.max(at, 0)];
    const plainWords = [...kept.slice(0, Math.max(at, 0)), { title: row.title, content: 'Words' }];
    rows[row.id] = { at: check(plainWords) ? 'name' : 'value', error: sections };
  }
  return { fields, rows };
}

/** Some details of a song, by name. */
export const pick = (song: SongChanges, details: readonly SongDetail[]): SongChanges =>
  Object.fromEntries(details.map((detail) => [detail, song[detail]]));

export const DETAIL_LABEL: Record<SongDetail, string> = {
  title: 'Title',
  artist: 'Songwriter',
  performer: 'Artist',
  key: 'Original key',
  bpm: 'BPM',
  time: 'Time',
  ccli: 'CCLI',
  themes: 'Themes',
  sections: 'Lyrics',
  youtubeUrl: 'YouTube link',
  sheets: 'Chord sheets',
};

const IN_A_SENTENCE = (detail: SongDetail) => (/^(BPM|CCLI|YouTube)/.test(DETAIL_LABEL[detail]) ? DETAIL_LABEL[detail] : DETAIL_LABEL[detail].toLowerCase());

/** "the original key", "the original key and the BPM", "the title, the songwriter and the BPM" */
export function namesOf(details: readonly SongDetail[]): string {
  const names = details.map((detail) => `the ${IN_A_SENTENCE(detail)}`);
  return [names.slice(0, -1).join(', '), names[names.length - 1]].filter(Boolean).join(' and ');
}

/** One side of a choice between two values: "Original key A". Of lyrics and links, only what the other side has not. */
export function choiceText(detail: SongDetail, mine: SongChanges, other: SongChanges): string {
  const label = DETAIL_LABEL[detail];
  const only = <T,>(own: readonly T[] = [], others: readonly T[] = []) => {
    const rest = own.filter((one) => !others.some((two) => JSON.stringify(one) === JSON.stringify(two)));
    return rest.length ? rest : own;
  };
  const list = (values: string[], between: string, before: string) => (values.length ? label + before + values.join(between) : `${label} not set`);
  if (detail === 'themes') return list(mine.themes ?? [], ', ', ' ');
  if (detail === 'sheets') return list(only(mine.sheets, other.sheets).map((sheet) => `${sheet.label} ${sheet.url}`), '\n', '\n');
  if (detail === 'sections') {
    return list(only(mine.sections, other.sections).map((section) => [section.title, section.content].filter(Boolean).join('\n')), '\n\n', '\n');
  }
  return `${label} ${mine[detail] || 'not set'}`;
}
