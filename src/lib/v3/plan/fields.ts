import { HIDDEN_ATTRIBUTE_KEYS, isPersonColumn } from '@/constants/runsheetColumns';
import { htmlToPlainText } from '@/lib/richText';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { SONG_KEYS_FIELD_KEY, isStoredSongKeys } from '../songs/serviceKey';
import { MAX_DURATION_MINUTES } from './duration';
import { findDisallowedMarkup } from './richTextGuard';
import { SECTION_FIELD_KEY, isStoredSection } from './sections';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanColumn, type PlanFieldKind } from './types';

/** Longest value saveField accepts (Rock memo attributes have no practical limit, the change log keeps 10k). */
export const MAX_FIELD_VALUE_LENGTH = 50_000;
export { MAX_DURATION_MINUTES };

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
  // Never a column, so this does not look for one: the plan's column list cannot name it.
  if (key === SECTION_FIELD_KEY) return 'section';
  if (key === SONG_KEYS_FIELD_KEY) return 'songKeys';
  if (HIDDEN_ATTRIBUTE_KEYS.includes(key) || isRestrictedPreacherNoteField(key)) return null;

  const column = columns.find((col) => col.key === key);
  if (!column) return null;
  if (column.kind) return column.kind;
  return isPersonColumn(column) ? 'person' : 'richText';
}

const TAG_ALIASES: Record<string, string> = { b: 'strong', i: 'em', strike: 's', del: 's' };
/** The CSS basic colour keywords, which Rock's editor stores as hex. */
const NAMED_COLORS: Record<string, string> = {
  black: '#000000', silver: '#c0c0c0', gray: '#808080', grey: '#808080', white: '#ffffff', maroon: '#800000', red: '#ff0000',
  purple: '#800080', fuchsia: '#ff00ff', green: '#008000', lime: '#00ff00', olive: '#808000', yellow: '#ffff00',
  navy: '#000080', blue: '#0000ff', teal: '#008080', aqua: '#00ffff',
};

/** A colour written as a keyword, #rgb/#rrggbb or rgb(), anywhere in a declaration value (shorthands, !important). */
const COLOR_TOKEN = new RegExp(`rgb\\([^)]*\\)|#[0-9a-fA-F]{3}\\b|\\b(?:${Object.keys(NAMED_COLORS).join('|')})\\b`, 'gi');

function canonicalColor(value: string): string {
  const v = value.trim().toLowerCase();
  if (NAMED_COLORS[v]) return NAMED_COLORS[v];
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(v);
  if (rgb && rgb.slice(1).every((n) => Number(n) <= 255)) {
    return `#${rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  }
  return v;
}

/**
 * An inline style in the form Rock's editor writes it: declarations kept in order with their values,
 * only spacing, property case, the trailing semicolon and the spelling of a colour normalised.
 */
function canonicalStyle(style: string): string {
  return style
    .split(';')
    .map((decl) => {
      const colon = decl.indexOf(':');
      if (colon < 0) return decl.trim();
      const prop = decl.slice(0, colon).trim().toLowerCase();
      const value = decl.slice(colon + 1).trim().replace(/\s+/g, ' ');
      return `${prop}:${value.replace(COLOR_TOKEN, canonicalColor)}`;
    })
    .filter(Boolean)
    .join(';');
}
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
      const normalizedAttrs = attrs
        .replace(/\s*=\s*'([^']*)'/g, '="$1"')
        .replace(/\s*=\s*"/g, '="')
        .replace(/(^|\s)style="([^"]*)"/gi, (_s, lead: string, style: string) => `${lead}style="${canonicalStyle(style)}"`)
        .replace(/\s+/g, ' ')
        .replace(/\s*\/?\s*$/, '');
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
    // Compared to the second (issue 355): the classic editor stores 3:17 as "3.283333333333333" and
    // V3 as "3.283333"; both are the same duration and must not read as a change or a conflict.
    return Number.isFinite(num) && num >= 0 ? String(Math.round(num * 60)) : MALFORMED + raw;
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

/**
 * Why a submitted value cannot be written, or null when it can. `restoring` (version history putting
 * an older value back) also lets a song be exactly "0": the classic editor's "music, no song yet",
 * which an empty value ("not music") would lose.
 */
export function validateFieldValue(kind: PlanFieldKind, value: string, { restoring = false }: { restoring?: boolean } = {}): string | null {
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
      if (!trimmed || (restoring && value === '0')) return null;
      const num = Number(trimmed);
      return Number.isSafeInteger(num) && num > 0 ? null : 'Invalid song.';
    }
    case 'section':
      // '' turns a heading back into an activity.
      return restoring || isStoredSection(value) ? null : 'Invalid section time.';
    case 'songKeys':
      // Also when an older value is put back: only keys of the list are ever stored.
      return isStoredSongKeys(value) ? null : 'Invalid song key.';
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
