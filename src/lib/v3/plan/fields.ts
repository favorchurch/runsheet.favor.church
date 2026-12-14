import { HIDDEN_ATTRIBUTE_KEYS, isPersonColumn } from '@/constants/runsheetColumns';
import { htmlToPlainText } from '@/lib/richText';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { findDisallowedMarkup } from './richTextGuard';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanColumn, type PlanFieldKind } from './types';

/** Longest value saveField accepts (Rock memo attributes have no practical limit, the change log keeps 10k). */
export const MAX_FIELD_VALUE_LENGTH = 50_000;
/** A single activity cannot run longer than a day. */
export const MAX_DURATION_MINUTES = 24 * 60;

const FIELD_ALIASES: Record<string, string> = {
  title: TITLE_FIELD_KEY,
  duration: DURATION_FIELD_KEY,
  songitemid: SONG_FIELD_KEY,
};

/** Accepts the canonical Rock key or its row-model alias (`title`, `duration`, `songItemId`). */
export function canonicalFieldKey(field: string): string {
  const trimmed = field.trim();
  return FIELD_ALIASES[trimmed.toLowerCase()] ?? trimmed;
}

type ColumnLike = { key: string; fieldTypeId?: number; kind?: PlanColumn['kind'] };

/**
 * What kind of field a canonical key is on this runsheet, or null when it is not an editable
 * activity field (unknown, hidden bookkeeping such as SIBLINGKEY, or restricted preacher notes).
 */
export function resolveFieldKind(key: string, columns: readonly ColumnLike[]): PlanFieldKind | null {
  if (key === TITLE_FIELD_KEY) return 'title';
  if (key === DURATION_FIELD_KEY) return 'duration';
  if (key === SONG_FIELD_KEY) return 'song';
  if (HIDDEN_ATTRIBUTE_KEYS.includes(key) || isRestrictedPreacherNoteField(key)) return null;

  const column = columns.find((col) => col.key === key);
  if (!column) return null;
  if (column.kind) return column.kind;
  return isPersonColumn(column) ? 'person' : 'richText';
}

const TAG_ALIASES: Record<string, string> = { b: 'strong', i: 'em', strike: 's', del: 's' };
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#160': ' ' };

/**
 * Rich text in a form that ignores how the markup is encoded but keeps what it renders: tag-name
 * case and synonyms (b/strong, i/em, strike/del/s), attribute quoting, entity spelling and runs of
 * whitespace. Two values equal here look the same, so neither can silently replace a real edit.
 */
function canonicalRichText(html: string): string {
  return html
    .replace(/&(#?\w+);/g, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g, (_m, close: string, name: string, attrs: string) => {
      const tag = name.toLowerCase();
      const normalizedAttrs = attrs.replace(/\s*=\s*'([^']*)'/g, '="$1"').replace(/\s+/g, ' ').replace(/\s*\/?\s*$/, '');
      return `<${close}${TAG_ALIASES[tag] ?? tag}${normalizedAttrs}>`;
    })
    .replace(/>\s+</g, '><')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Prefix that keeps a malformed stored number distinct from every valid one: valid forms are String(Number) output, which never holds ':'. */
const MALFORMED = 'malformed:';

/**
 * The comparable form of a stored or submitted value. A malformed duration or song id compares only
 * with the same text, never with the empty or zero value it would display as, so a concurrent change
 * to a malformed value is still a conflict. A value already malformed when the plan loaded conflicts
 * once with Rock's raw text as theirs; resending from that text writes.
 */
export function normalizeFieldValue(kind: PlanFieldKind, value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  if (kind === 'duration') {
    const num = Number(raw || '0');
    return Number.isFinite(num) && num >= 0 ? String(num) : MALFORMED + raw;
  }
  if (kind === 'song') {
    if (!raw) return '';
    const num = Number(raw);
    return Number.isSafeInteger(num) && num > 0 ? String(num) : MALFORMED + raw;
  }
  return kind === 'title' || kind === 'richText' ? canonicalRichText(raw) : raw;
}

export function fieldValuesEqual(kind: PlanFieldKind, a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizeFieldValue(kind, a) === normalizeFieldValue(kind, b);
}

/** Why a submitted value cannot be written, or null when it can. */
export function validateFieldValue(kind: PlanFieldKind, value: string): string | null {
  if (value.length > MAX_FIELD_VALUE_LENGTH) return 'This value is too long.';

  switch (kind) {
    case 'duration': {
      const trimmed = value.trim();
      const num = Number(trimmed);
      if (!trimmed || !Number.isFinite(num) || num < 0 || num > MAX_DURATION_MINUTES) {
        return 'Duration must be a number of minutes between 0 and 1440.';
      }
      return null;
    }
    case 'song': {
      const trimmed = value.trim();
      if (!trimmed) return null;
      const num = Number(trimmed);
      return Number.isSafeInteger(num) && num > 0 ? null : 'Invalid song.';
    }
    case 'title': {
      if (!htmlToPlainText(value).trim()) return 'Title is required.';
      const markup = findDisallowedMarkup(value);
      return markup ? `Rich text was not sanitised: ${markup}.` : null;
    }
    default: {
      const markup = findDisallowedMarkup(value);
      return markup ? `Rich text was not sanitised: ${markup}.` : null;
    }
  }
}
