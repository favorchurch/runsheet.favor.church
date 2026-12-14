import { PREACHER_NOTES_ATTRIBUTE_GUID, PREACHER_NOTES_ATTRIBUTE_KEY } from '@/lib/preacherNotes';
import type { V3ChangeEntryInput, V3SanitizedChangeEntry } from './types';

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
 * restricted preacher notes the summary is replaced with `"Preacher notes changed"`, since a
 * free-text summary could carry note content.
 */
export function sanitizeSnapshotSummary(
  summary: string | null | undefined,
  entries: readonly Pick<V3ChangeEntryInput, 'fieldKey'>[],
): string | null {
  if (entries.some((entry) => isRestrictedChangeFieldKey(entry.fieldKey))) {
    return PREACHER_NOTES_CHANGE_SUMMARY;
  }
  const trimmed = typeof summary === 'string' ? summary.trim() : '';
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
    return {
      itemId,
      fieldKey,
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

/**
 * True when a record identifies a restricted attribute through a metadata property, matched
 * case-insensitively (`key`, `Key`, `AttributeKey`, `attribute_guid`, ...). Also looks one
 * level into object-valued properties, e.g. Rock's `{ Attribute: { Key }, Value }`.
 */
function refersToRestrictedAttribute(record: Record<string, unknown>, depth = 1): boolean {
  for (const [prop, propValue] of Object.entries(record)) {
    if (
      typeof propValue === 'string' &&
      SNAPSHOT_METADATA_PROPS.has(normalizeKeyToken(prop)) &&
      isRestrictedPreacherNoteField(propValue)
    ) {
      return true;
    }
    if (
      depth > 0 &&
      propValue !== null &&
      typeof propValue === 'object' &&
      !Array.isArray(propValue) &&
      refersToRestrictedAttribute(propValue as Record<string, unknown>, depth - 1)
    ) {
      return true;
    }
  }
  return false;
}

function isRestrictedRecord(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !(value instanceof Date) &&
    refersToRestrictedAttribute(value as Record<string, unknown>)
  );
}

function sanitizeSnapshotNode(value: unknown, seen: WeakSet<object>): unknown {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) return [];
    seen.add(value);
    return value
      .filter((entry) => !isRestrictedRecord(entry))
      .map((entry) => sanitizeSnapshotNode(entry, seen));
  }

  if (value !== null && typeof value === 'object') {
    if (seen.has(value)) return null;
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (isRestrictedPreacherNoteField(key) || isRestrictedRecord(nested)) {
        continue;
      }
      out[key] = sanitizeSnapshotNode(nested, seen);
    }
    return out;
  }

  return value;
}

/**
 * Recursively removes restricted preacher-note keys/values from a version snapshot
 * payload before it is persisted to the store.
 */
export function sanitizeSnapshotForStorage<T>(value: T): T {
  return sanitizeSnapshotNode(value, new WeakSet<object>()) as T;
}
