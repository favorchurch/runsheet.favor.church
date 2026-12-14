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
 * Sanitizes a single change log entry before persistence.
 * Guarantees restricted preacher-note values are stripped (`null`) and their
 * summary is fixed to `"Preacher notes changed"`.
 */
export function sanitizeChangeEntry(input: V3ChangeEntryInput): V3SanitizedChangeEntry {
  const fullFieldKey = input.fieldKey.trim();
  const fieldKey = fullFieldKey.slice(0, MAX_FIELD_KEY_LENGTH);
  if (!fieldKey) {
    throw new Error('Change log entry fieldKey must be non-empty.');
  }

  const itemId = normalizeItemId(input.itemId);

  // Check both keys: truncation can cut a restricted marker off, or leave one behind
  // (e.g. a GUID that only matches exactly once trailing characters are cut).
  if (isRestrictedPreacherNoteField(fullFieldKey) || isRestrictedPreacherNoteField(fieldKey)) {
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

const SNAPSHOT_KEY_CANDIDATE_FIELDS = ['key', 'fieldKey', 'attributeKey', 'guid', 'attributeGuid'] as const;

function sanitizeSnapshotNode(value: unknown, seen: WeakSet<object>): unknown {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) return [];
    seen.add(value);
    return value
      .filter((entry) => {
        if (!entry || typeof entry !== 'object') return true;
        const record = entry as Record<string, unknown>;
        return !SNAPSHOT_KEY_CANDIDATE_FIELDS.some(
          (prop) => typeof record[prop] === 'string' && isRestrictedPreacherNoteField(record[prop] as string),
        );
      })
      .map((entry) => sanitizeSnapshotNode(entry, seen));
  }

  if (value !== null && typeof value === 'object') {
    if (seen.has(value)) return null;
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (isRestrictedPreacherNoteField(key)) {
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
