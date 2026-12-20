import { durationToStored, sameDuration, secondsToMinutes } from '@/lib/v3/plan/duration';
import { MAX_DURATION_MINUTES } from '@/lib/v3/plan/fields';

/** A cell by row and column of the table. */
export interface CellAt {
  row: number;
  col: number;
}

export type CellMove = 'Tab' | 'ShiftTab' | 'Enter' | 'ShiftEnter' | 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/**
 * Where a selection key goes from a cell (A2). Tab and Shift+Tab wrap to the next or previous row, Enter and
 * Shift+Enter go down and up, the arrows stay in the table. Null when the move would leave the grid.
 */
export function moveCell(at: CellAt, key: CellMove, size: { rows: number; cols: number }): CellAt | null {
  const to = (row: number, col: number): CellAt | null => (row >= 0 && row < size.rows && col >= 0 && col < size.cols ? { row, col } : null);
  switch (key) {
    case 'Enter':
    case 'ArrowDown':
      return to(at.row + 1, at.col);
    case 'ShiftEnter':
    case 'ArrowUp':
      return to(at.row - 1, at.col);
    case 'ArrowRight':
      return to(at.row, at.col + 1);
    case 'ArrowLeft':
      return to(at.row, at.col - 1);
    default: {
      const flat = at.row * size.cols + at.col + (key === 'Tab' ? 1 : -1);
      return flat < 0 || flat >= size.rows * size.cols ? null : { row: Math.floor(flat / size.cols), col: flat % size.cols };
    }
  }
}

/** The selection key an event stands for, when it moves a selected cell. */
export function selectionMove(event: { key: string; shiftKey: boolean }): CellMove | null {
  switch (event.key) {
    case 'ArrowUp':
    case 'ArrowDown':
    case 'ArrowLeft':
    case 'ArrowRight':
      return event.shiftKey ? null : event.key;
    case 'Tab':
      return event.shiftKey ? 'ShiftTab' : 'Tab';
    case 'Enter':
      return event.shiftKey ? 'ShiftEnter' : 'Enter';
    default:
      return null;
  }
}

/** One printable character typed on a selected cell: it opens the cell and goes on the end of its text (A1). */
export function typedCharacter(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; isComposing?: boolean }): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return null;
  return event.key.length === 1 ? event.key : null;
}

/**
 * The text waiting for a text cell's editor to come up: keys pressed on the same cell before then all go in, in
 * order; a different cell starts afresh. Null when there is none.
 */
export function pendingText(pending: string | null, text: string | undefined, sameCell: boolean): string | null {
  return ((sameCell ? (pending ?? '') : '') + (text ?? '')) || null;
}

export const DURATION_HINT = 'Use 2, 2:30 or 1:02:30.';

/**
 * A typed duration in minutes: "2" (2 min), "2:30" (2 min 30 s) or "1:02:30" (1 h 2 min 30 s), from 0
 * to a day. Seconds and minutes after an hour are two digits from 00 to 59. Null for anything else.
 */
export function parseDuration(text: string): number | null {
  const match = text.trim().match(/^(\d{1,4})(?::(\d{2}))?(?::(\d{2}))?$/);
  if (!match) return null;
  const [, first, second, third] = match;
  let seconds: number;
  if (third !== undefined) {
    if (Number(first) > 24 || Number(second) > 59 || Number(third) > 59) return null;
    seconds = Number(first) * 3600 + Number(second) * 60 + Number(third);
  } else {
    if (second !== undefined && Number(second) > 59) return null;
    seconds = Number(first) * 60 + Number(second ?? 0);
  }
  return seconds > MAX_DURATION_MINUTES * 60 ? null : secondsToMinutes(seconds);
}

/** What a duration box stores for typed text: minutes as saved, or the text as typed while it is not a duration. */
export function durationStoredFor(text: string): string {
  const minutes = parseDuration(text);
  return minutes === null ? text : durationToStored(minutes);
}

/** Whether the draft still stands for the stored duration (typing "1:02:30" keeps it while 62.5 is stored). */
export function draftMatches(draft: string, minutes: number): boolean {
  const typed = parseDuration(draft);
  return typed !== null && sameDuration(typed, minutes);
}
