import { htmlToPlainText } from '@/lib/richText';
import { MAX_DURATION_MINUTES } from '@/lib/v3/plan/fields';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';

/** How field values are written by the V3 editor, in the formats the runsheet already stores. */

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** A typed title as stored text: markup characters escaped, so it is never read as HTML. */
export function titleToStored(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => ESCAPES[ch]);
}

export interface PersonToken {
  /** The text stored in the people column, e.g. "Ana Lopez" or "Sam Tan (guest)". */
  raw: string;
  name: string;
  isGuest: boolean;
}

/** Splits a people column the way the runsheet stores it (comma, semicolon or newline separated). */
export function splitPeople(value: string): PersonToken[] {
  if (!value || !value.trim()) return [];
  return value
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((raw) => ({ raw, name: raw.replace(/\s*\(guest\)$/i, '').trim(), isGuest: /\(guest\)$/i.test(raw) }));
}

export function joinPeople(tokens: readonly Pick<PersonToken, 'raw'>[]): string {
  return tokens.map((token) => token.raw).join(', ');
}

export const TITLE_REQUIRED = 'Give the activity a title so others can find it.';
export const DURATION_INVALID = `Enter a whole number of minutes from 0 to ${MAX_DURATION_MINUTES}.`;

/** Whole minutes from 0 to a day, as typed into the stepper or a grid cell; null otherwise. */
export function parseMinutes(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const minutes = Number(trimmed);
  return minutes <= MAX_DURATION_MINUTES ? minutes : null;
}

/** A typed minutes box as stored: whole minutes normalized ("045" is "45"), anything else as typed so it reads invalid. */
export function minutesToStored(text: string): string {
  const minutes = parseMinutes(text);
  return minutes === null ? text : String(minutes);
}

/** Client checks before a value is sent; the server checks again. */
export function validateLocalField(field: string, value: string): string | null {
  if (field === TITLE_FIELD_KEY) return htmlToPlainText(value).trim() ? null : TITLE_REQUIRED;
  if (field === DURATION_FIELD_KEY) return parseMinutes(value) === null ? DURATION_INVALID : null;
  return null;
}
