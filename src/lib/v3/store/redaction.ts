import { PREACHER_NOTES_ATTRIBUTE_GUID, PREACHER_NOTES_ATTRIBUTE_KEY } from '@/lib/preacherNotes';
import type { V3ChangeEntryInput, V3ChangeLogEntry, V3SanitizedChangeEntry } from './types';

export const PREACHER_NOTES_CHANGE_SUMMARY = 'Preacher notes changed';

const MAX_FIELD_KEY_LENGTH = 120;
const MAX_VALUE_LENGTH = 10_000;
const MAX_SUMMARY_LENGTH = 500;
const PREVIEW_VALUE_LENGTH = 80;

const NORMALIZED_PREACHER_NOTES_KEY = normalizeKeyToken(PREACHER_NOTES_ATTRIBUTE_KEY);
const NORMALIZED_PREACHER_NOTES_GUID = normalizeKeyToken(PREACHER_NOTES_ATTRIBUTE_GUID);

function normalizeKeyToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Identifies any field key or attribute identifier referring to restricted Preacher Notes.
 * Restricted preacher-note values must never be stored in change logs or version snapshots.
 */
export function isRestrictedPreacherNoteField(fieldKey: string | null | undefined): boolean {
  if (typeof fieldKey !== 'string') return false;
  const token = normalizeKeyToken(fieldKey);
  if (!token) return false;
  return (
    token === NORMALIZED_PREACHER_NOTES_KEY ||
    token === NORMALIZED_PREACHER_NOTES_GUID ||
    token.includes('preachernote')
  );
}

function normalizeOptionalText(value: string | null | undefined, maxLength = MAX_VALUE_LENGTH): string | null {
  if (value === null || value === undefined) return null;
  const str = String(value);
  return str.length > maxLength ? str.slice(0, maxLength) : str;
}

function normalizeItemId(itemId: number | null | undefined): number | null {
  if (itemId === null || itemId === undefined) return null;
  return Number.isSafeInteger(itemId) && itemId > 0 ? itemId : null;
}

function truncatePreview(value: string): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= PREVIEW_VALUE_LENGTH) return collapsed;
  return `${collapsed.slice(0, PREVIEW_VALUE_LENGTH - 1)}…`;
}

function humanizeFieldKey(fieldKey: string): string {
  const trimmed = fieldKey.trim();
  if (!trimmed) return 'Field';
  return trimmed
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a concise human-readable summary for a change log entry.
 * For restricted preacher-note fields, always returns `"Preacher notes changed"`.
 */
export function buildChangeSummary(input: V3ChangeEntryInput): string {
  if (isRestrictedPreacherNoteField(input.fieldKey)) {
    return PREACHER_NOTES_CHANGE_SUMMARY;
  }

  const explicit = typeof input.summary === 'string' ? input.summary.trim() : '';
  if (explicit) {
    return explicit.length > MAX_SUMMARY_LENGTH
      ? `${explicit.slice(0, MAX_SUMMARY_LENGTH - 1)}…`
      : explicit;
  }

  const label = humanizeFieldKey(input.fieldKey);
  const itemSuffix = input.itemLabel?.trim() ? ` on "${truncatePreview(input.itemLabel)}"` : '';
  const before = input.beforeValue?.trim() ?? '';
  const after = input.afterValue?.trim() ?? '';

  if (!before && after) {
    return `Set ${label}${itemSuffix} to "${truncatePreview(after)}"`;
  }
  if (before && !after) {
    return `Cleared ${label}${itemSuffix}`;
  }
  return `Updated ${label}${itemSuffix}`;
}

/**
 * True when a change entry's field key is restricted, checking both the full trimmed key and
 * the stored (truncated) key: truncation can cut a restricted marker off, or leave one behind
 * (e.g. a GUID that only matches exactly once trailing characters are cut).
 */
export function isRestrictedChangeFieldKey(rawFieldKey: string): boolean {
  const full = rawFieldKey.trim();
  return isRestrictedPreacherNoteField(full) || isRestrictedPreacherNoteField(full.slice(0, MAX_FIELD_KEY_LENGTH));
}

/**
 * Sanitizes a caller-supplied version snapshot summary. When any change in the save touches
 * restricted preacher notes the summary is replaced with `"Preacher notes changed"`. When the
 * snapshot itself had restricted content removed (`snapshotRedacted`, from
 * `sanitizeSnapshotWithRedactions`) the summary is dropped, since free text could quote any
 * part of the removed notes.
 */
export function sanitizeSnapshotSummary(
  summary: string | null | undefined,
  entries: readonly Pick<V3ChangeEntryInput, 'fieldKey'>[],
  snapshotRedacted = false,
): string | null {
  if (entries.some((entry) => isRestrictedChangeFieldKey(entry.fieldKey))) {
    return PREACHER_NOTES_CHANGE_SUMMARY;
  }
  const trimmed = typeof summary === 'string' ? summary.trim() : '';
  if (snapshotRedacted) return null;
  if (!trimmed) return null;
  return trimmed.length > MAX_SUMMARY_LENGTH ? `${trimmed.slice(0, MAX_SUMMARY_LENGTH - 1)}…` : trimmed;
}

/**
 * Sanitizes a single change log entry before persistence.
 * Guarantees restricted preacher-note values are stripped (`null`) and their
 * summary is fixed to `"Preacher notes changed"`.
 */
export function sanitizeChangeEntry(input: V3ChangeEntryInput): V3SanitizedChangeEntry {
  const fieldKey = input.fieldKey.trim().slice(0, MAX_FIELD_KEY_LENGTH);
  if (!fieldKey) {
    throw new Error('Change log entry fieldKey must be non-empty.');
  }

  const itemId = normalizeItemId(input.itemId);

  if (isRestrictedChangeFieldKey(input.fieldKey)) {
    // A fixed key, so free text matched as restricted never reaches the stored field key.
    return {
      itemId,
      fieldKey: PREACHER_NOTES_ATTRIBUTE_KEY,
      beforeValue: null,
      afterValue: null,
      summary: PREACHER_NOTES_CHANGE_SUMMARY,
    };
  }

  const beforeValue = normalizeOptionalText(input.beforeValue);
  const afterValue = normalizeOptionalText(input.afterValue);

  return {
    itemId,
    fieldKey,
    beforeValue,
    afterValue,
    summary: buildChangeSummary({
      ...input,
      fieldKey,
      beforeValue,
      afterValue,
    }),
  };
}

/** Metadata property names (normalized: lowercase alphanumerics) that identify an attribute. */
const SNAPSHOT_METADATA_PROPS = new Set(['key', 'fieldkey', 'attributekey', 'guid', 'attributeguid']);
/** Wrapper property that carries attribute metadata one level down, as in Rock's `{ Attribute: { Key }, Value }`. */
const SNAPSHOT_ATTRIBUTE_WRAPPER_PROP = 'attribute';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
}

/**
 * True when a record identifies a restricted attribute through its own metadata properties,
 * matched case-insensitively (`key`, `Key`, `AttributeKey`, `attribute_guid`, ...), or through
 * an `Attribute` wrapper. Other nested records are judged on their own during recursion, so a
 * container holding one restricted entry keeps its other entries.
 */
function isRestrictedRecord(value: unknown, allowWrapper = true): boolean {
  if (!isPlainRecord(value)) return false;
  for (const [prop, propValue] of Object.entries(value)) {
    const name = normalizeKeyToken(prop);
    if (typeof propValue === 'string' && SNAPSHOT_METADATA_PROPS.has(name) && isRestrictedPreacherNoteField(propValue)) {
      return true;
    }
    if (allowWrapper && name === SNAPSHOT_ATTRIBUTE_WRAPPER_PROP && isRestrictedRecord(propValue, false)) {
      return true;
    }
  }
  return false;
}

interface SnapshotSanitizeContext {
  /** The objects this one sits inside. Only one of these is a cycle: the same object in two places is kept in both. */
  path: Set<object>;
  redacted: boolean;
}

function sanitizeSnapshotNode(value: unknown, ctx: SnapshotSanitizeContext): unknown {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }

  if (Array.isArray(value)) {
    if (ctx.path.has(value)) return [];
    ctx.path.add(value);
    const out: unknown[] = [];
    for (const entry of value) {
      if (isRestrictedRecord(entry)) {
        ctx.redacted = true;
        continue;
      }
      out.push(sanitizeSnapshotNode(entry, ctx));
    }
    ctx.path.delete(value);
    return out;
  }

  if (value !== null && typeof value === 'object') {
    if (ctx.path.has(value)) return null;
    ctx.path.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (isRestrictedPreacherNoteField(key) || isRestrictedRecord(nested)) {
        ctx.redacted = true;
        continue;
      }
      out[key] = sanitizeSnapshotNode(nested, ctx);
    }
    ctx.path.delete(value);
    return out;
  }

  return value;
}

/**
 * Recursively removes restricted preacher-note keys/values from a version snapshot payload
 * before it is persisted, and reports whether anything was removed so a caller-supplied
 * summary can be dropped. A root that is itself a restricted record becomes `{}`.
 */
export function sanitizeSnapshotWithRedactions<T>(value: T): { snapshot: T; redacted: boolean } {
  if (isRestrictedRecord(value)) {
    return { snapshot: {} as T, redacted: true };
  }
  const ctx: SnapshotSanitizeContext = { path: new Set<object>(), redacted: false };
  const snapshot = sanitizeSnapshotNode(value, ctx) as T;
  return { snapshot, redacted: ctx.redacted };
}

/**
 * Recursively removes restricted preacher-note keys/values from a version snapshot
 * payload before it is persisted to the store.
 */
export function sanitizeSnapshotForStorage<T>(value: T): T {
  return sanitizeSnapshotWithRedactions(value).snapshot;
}

/** A person as Rock stores one: an alias GUID, alone, in a list, or quoted in a summary. */
const PERSON_KEYS = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;
/** Not blank: a blank would read as "cleared". */
const NO_NAME = 'Unknown person';
/** A text with every raw person key in it replaced. */
export const withoutPersonKeys = (text: string) => text.replace(PERSON_KEYS, NO_NAME);

/**
 * The change log as it is sent to someone. Nobody's summary quotes a raw person key, and the values of someone who may
 * only view hold none (issue 497). A restore needs the key to put that person back, so whoever may edit, and so
 * restore, still gets it in the values.
 */
export function entriesForReader(entries: V3ChangeLogEntry[], canEdit: boolean): V3ChangeLogEntry[] {
  return entries.map((entry) => {
    const summary = withoutPersonKeys(entry.summary);
    if (canEdit) return { ...entry, summary };
    return {
      ...entry,
      summary,
      beforeValue: entry.beforeValue && withoutPersonKeys(entry.beforeValue),
      afterValue: entry.afterValue && withoutPersonKeys(entry.afterValue),
    };
  });
}

/** A saved version, or any part of one, for someone who may only view: no text in it holds a raw person key. */
export function snapshotForViewer<T>(value: T): T {
  if (typeof value === 'string') return withoutPersonKeys(value) as T;
  if (Array.isArray(value)) return value.map((part) => snapshotForViewer(part)) as T;
  if (!isPlainRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, snapshotForViewer(part)])) as T;
}
