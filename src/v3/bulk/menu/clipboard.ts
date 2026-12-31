import { htmlToPlainText } from '@/lib/richText';
import { durationInputText, durationToStored } from '@/lib/v3/plan/duration';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { titleToStored } from '@/v3/sync/values';
import { DURATION_HINT, parseDuration } from '../cells';
import type { TableColumn } from '../layout';
import { peopleCellText } from '../people/peopleModel';

/** What People says when what is pasted did not come from a People cell (C16). */
export const PEOPLE_PASTE_HINT = 'Copy a People cell to paste people here.';
/** What an Activity cell says to an empty paste: a title is never empty once it is left. */
export const TITLE_PASTE_HINT = 'An activity needs a name.';
/** What Paste says with nothing copied. */
export const NOTHING_TO_PASTE = 'Nothing to paste.';

/**
 * A copied cell (issue 351 M5, C16). Text cells keep their formatting (`html`); People keeps each person column's
 * value; everything carries its plain text for other apps.
 */
export type CellClip =
  | { kind: 'text'; text: string }
  | { kind: 'rich'; html: string; text: string }
  | { kind: 'people'; values: Array<{ key: string; value: string }>; text: string };

/** What a cell holds now, as the grid shows it. */
export type ValueOf = (activity: PlanActivity, key: string) => string;

/** A cell copied: its value as the clipboard holds it. Null for a column that holds nothing to copy. */
export function copyCell(column: TableColumn, activity: PlanActivity, valueOf: ValueOf): CellClip | null {
  switch (column.kind) {
    case 'title':
      return { kind: 'text', text: activity.titleText };
    case 'minutes':
      return { kind: 'text', text: durationInputText(activity.durationMinutes) };
    case 'rich': {
      const html = valueOf(activity, column.key);
      return { kind: 'rich', html, text: htmlToPlainText(html) };
    }
    case 'people': {
      const values = activity.people.map((cell) => ({ key: cell.key, value: valueOf(activity, cell.key) }));
      return { kind: 'people', values, text: peopleCellText(values.map((entry) => entry.value)) };
    }
    default:
      return null;
  }
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Plain text as a text cell stores it: a paragraph a line. */
export function textToRich(text: string): string {
  const lines = text.split(/\r?\n+/).filter((line) => line.trim() !== '');
  return lines.map((line) => '<p>' + escapeHtml(line) + '</p>').join('');
}

/** The values a paste writes into a cell, by field key, or why it cannot (Duration that is not a duration, People from elsewhere). */
export type PasteResult = { writes: Array<[key: string, value: string]> } | { problem: string };

/**
 * A copied cell pasted on another (M5): it replaces what the target holds. Text keeps its formatting between text
 * cells; a Duration takes only a duration; People take only what a People cell holds, column by column.
 */
export function pasteInto(column: TableColumn, activity: PlanActivity, clip: CellClip): PasteResult {
  switch (column.kind) {
    case 'people': {
      if (clip.kind !== 'people') return { problem: PEOPLE_PASTE_HINT };
      // Same column first; the other columns take, in order, the values no column of this activity matched.
      const keys = new Set(activity.people.map((cell) => cell.key));
      const spare = clip.values.filter((entry) => !keys.has(entry.key));
      const writes = activity.people.map((cell): [string, string] => [cell.key, (clip.values.find((entry) => entry.key === cell.key) ?? spare.shift())?.value ?? '']);
      return { writes };
    }
    case 'minutes': {
      const minutes = parseDuration(clip.text);
      return minutes === null ? { problem: DURATION_HINT } : { writes: [[column.key, durationToStored(minutes)]] };
    }
    case 'title': {
      const text = clip.text.replace(/\s+/g, ' ').trim();
      return text ? { writes: [[column.key, titleToStored(text)]] } : { problem: TITLE_PASTE_HINT };
    }
    case 'rich':
      return { writes: [[column.key, clip.kind === 'rich' ? clip.html : textToRich(clip.text)]] };
    default:
      return { writes: [] };
  }
}

/** The letter a shortcut was pressed with: a layout without Latin letters reports the key's place. */
export function shortcutLetter(event: { key: string; code?: string }): string {
  const key = event.key.toLowerCase();
  return /^[a-z]$/.test(key) ? key : (/^Key([A-Z])$/.exec(event.code ?? '')?.[1].toLowerCase() ?? key);
}

/** The clipboard key a press on a selected cell stands for: Ctrl/Cmd+X, C or V. */
export function clipboardShortcut(event: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): 'cut' | 'copy' | 'paste' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return null;
  const letter = shortcutLetter(event);
  return letter === 'x' ? 'cut' : letter === 'c' ? 'copy' : letter === 'v' ? 'paste' : null;
}
