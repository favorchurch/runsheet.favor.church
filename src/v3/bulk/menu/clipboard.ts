import { durationToStored } from '@/lib/v3/plan/duration';
import { titleToStored } from '@/v3/sync/values';
import { DURATION_HINT, parseDuration } from '../cells';
import type { TableColumn } from '../layout';

/** What People says when what is pasted did not come from a People cell (C16). */
export const PEOPLE_PASTE_HINT = 'Copy a People cell to paste people here.';
/** What an Activity cell says to an empty paste: a title is never empty once it is left. */
export const TITLE_PASTE_HINT = 'An activity needs a name.';
/** What Paste says with nothing copied. */
export const NOTHING_TO_PASTE = 'Nothing to paste.';

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Plain text as a text cell stores it: a paragraph a line. */
export function textToRich(text: string): string {
  const lines = text.split(/\r?\n+/).filter((line) => line.trim() !== '');
  return lines.map((line) => '<p>' + escapeHtml(line) + '</p>').join('');
}

/** The values a paste writes into a cell, by field key, or why it cannot (Duration that is not a duration, People from elsewhere). */
export type PasteResult = { writes: Array<[key: string, value: string]> } | { problem: string };

/**
 * Words copied outside Runsheet, pasted on a cell (M5): they replace what it holds. A Duration takes only a
 * duration, and People only what Runsheet copied (block/format.ts), which paste/plan.ts puts in.
 */
export function pasteInto(column: TableColumn, words: string): PasteResult {
  switch (column.kind) {
    case 'people':
      return { problem: PEOPLE_PASTE_HINT };
    case 'minutes': {
      const minutes = parseDuration(words);
      return minutes === null ? { problem: DURATION_HINT } : { writes: [[column.key, durationToStored(minutes)]] };
    }
    case 'title': {
      const text = words.replace(/\s+/g, ' ').trim();
      return text ? { writes: [[column.key, titleToStored(text)]] } : { problem: TITLE_PASTE_HINT };
    }
    case 'rich':
      return { writes: [[column.key, textToRich(words)]] };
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
