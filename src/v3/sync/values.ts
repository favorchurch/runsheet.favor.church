import { htmlToPlainText } from '@/lib/richText';
import { durationToStored, isStoredDuration, parseDurationText } from '@/lib/v3/plan/duration';
import { MAX_DURATION_MINUTES } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY, isStoredSection } from '@/lib/v3/plan/sections';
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
export const DURATION_INVALID = `Enter minutes, or minutes and seconds like 3:17, up to ${MAX_DURATION_MINUTES} minutes.`;

/**
 * Minutes as typed into the stepper or a grid cell: "47", or "3:17" with seconds 00-59, from 0 to a
 * day; null otherwise.
 */
export function parseMinutes(text: string): number | null {
  return parseDurationText(text);
}

/** A typed duration box as stored: minutes normalized ("045" is "45", "3:17" is "3.283333"), anything else as typed so it reads invalid. */
export function minutesToStored(text: string): string {
  const minutes = parseMinutes(text);
  return minutes === null ? text : durationToStored(minutes);
}

/** Client checks before a value is sent; the server checks again. */
export function validateLocalField(field: string, value: string): string | null {
  if (field === TITLE_FIELD_KEY) return htmlToPlainText(value).trim() ? null : TITLE_REQUIRED;
  if (field === DURATION_FIELD_KEY) return isStoredDuration(value) ? null : DURATION_INVALID;
  if (field === SECTION_FIELD_KEY) return isStoredSection(value) ? null : 'Choose when the section ends again.';
  return null;
}
