import { htmlToPlainText } from '@/lib/richText';
import { formatDuration } from '@/lib/v3/plan/duration';
import { fieldValuesEqual } from '@/lib/v3/plan/fields';
import { sectionWords } from '@/lib/v3/sections/change/words';
import type { PlanFieldKind } from '@/lib/v3/plan/types';

const PERSON_KEY = /^(?:\d+|[0-9a-fA-F-]{32,36})$/;

/** A person cell as names only: a stored key that resolved to no name never reaches a screen. */
export function personNames(value: string): string {
  return value
    .split(/([,;\n]\s*)/)
    .map((part) => (PERSON_KEY.test(part.trim()) ? 'Unknown person' : part))
    .join('');
}

/**
 * A stored value as the sheet shows it; an empty one reads "Blank". A section's set end is a clock time
 * when the runsheet's start is given.
 */
export function readableValue(kind: PlanFieldKind, value: string, startMinutes?: number): string {
  const raw = value.trim();
  if (kind === 'section') return sectionWords(raw, startMinutes);
  let text = raw;
  if (kind === 'title' || kind === 'richText') {
    text = htmlToPlainText(raw).replace(/\s+/g, ' ').trim();
    if (!text && /<(?:img|video|audio|hr)\b/i.test(raw)) text = 'Media';
  } else if (raw && kind === 'duration') {
    text = Number.isFinite(Number(raw)) ? formatDuration(Number(raw)) : raw;
  } else if (raw && kind === 'song') {
    text = `Song #${raw}`;
  } else if (kind === 'person') {
    text = personNames(raw);
  }
  return text || 'Blank';
}

/** `same` when the target already holds the new value, `ready` when it still holds the old one. */
export function fieldFit(kind: PlanFieldKind, current: string, before: string, after: string): 'same' | 'ready' | 'replace' {
  if (fieldValuesEqual(kind, current, after)) return 'same';
  return fieldValuesEqual(kind, current, before) ? 'ready' : 'replace';
}
