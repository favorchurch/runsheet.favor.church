import { canonicalFieldKey, fieldValuesEqual, resolveFieldKind } from '@/lib/v3/plan/fields';
import type { SaveFieldInput, ServicePlan } from '@/lib/v3/plan/types';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';

/** One saved version: every change recorded by one save (one revision). */
export interface HistoryVersion {
  revision: number;
  at: string;
  by: string;
  summary: string;
}

/** The store keeps at most this many characters of a value: a value this long may be cut short. */
const STORED_VALUE_MAX = 10_000;

/** Changes to the activity list itself: Restore leaves these alone (Undo and Restore activity own them). */
const STRUCTURAL_FIELDS = new Set(['activity', 'order']);

function sentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return /[.!?…"”]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** Groups the change log into versions, newest first, one summary line per version. */
export function groupVersions(entries: readonly V3ChangeLogEntry[]): HistoryVersion[] {
  const byRevision = new Map<number, V3ChangeLogEntry[]>();
  for (const entry of entries) {
    const list = byRevision.get(entry.revision);
    if (list) list.push(entry);
    else byRevision.set(entry.revision, [entry]);
  }
  return Array.from(byRevision, ([revision, list]) => {
    const ordered = [...list].sort((a, b) => a.entryIndex - b.entryIndex);
    return {
      revision,
      at: ordered[0].changedAt,
      by: ordered[0].actorDisplayName,
      summary: Array.from(new Set(ordered.map((e) => sentence(e.summary)).filter(Boolean))).join(' '),
    };
  }).sort((a, b) => b.revision - a.revision);
}

function dayKey(date: Date, timeZone?: string): string {
  return date.toLocaleDateString('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** "Today 7:48 AM", or "Sat 12 Dec 9:14 PM" (with the year when it is not this year). */
export function formatVersionTime(iso: string, now: Date, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  if (dayKey(date, timeZone) === dayKey(now, timeZone)) return `Today ${time}`;
  const sameYear = dayKey(date, timeZone).slice(0, 4) === dayKey(now, timeZone).slice(0, 4);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = [part('weekday'), part('day'), part('month'), part('year')].filter(Boolean).join(' ');
  return `${day} ${time}`;
}

export interface RestorePlan {
  /** Field writes that bring the runsheet back to the chosen version. */
  writes: SaveFieldInput[];
  /** Later changes Restore cannot undo: added, moved or deleted activities, restricted notes, gone activities. */
  skipped: number;
}

/**
 * What restoring `revision` writes: for every field changed after it, the value it had then (the
 * "before" of its first later change). Written with the current value as `baseValue`, so a
 * restore never overwrites an edit made since the history was read, and saved as a new version.
 * The current value is the plan's, unless the log holds a change saved after the plan loaded (an
 * edit made in this tab, which does not reload the plan): then it is that change's value.
 */
export function planRestore(
  entries: readonly V3ChangeLogEntry[],
  revision: number,
  plan: Pick<ServicePlan, 'channelId' | 'columns' | 'activities' | 'loadedAt'>,
): RestorePlan {
  const loadedAt = Date.parse(plan.loadedAt);
  const later = entries
    .filter((e) => e.revision > revision)
    .sort((a, b) => a.revision - b.revision || a.entryIndex - b.entryIndex);
  const targets = new Map<string, { itemId: number; field: string; value: string } | null>();
  const latest = new Map<string, V3ChangeLogEntry>();
  let skipped = 0;
  for (const entry of later) {
    const field = canonicalFieldKey(entry.fieldKey);
    if (entry.itemId === null || STRUCTURAL_FIELDS.has(entry.fieldKey) || isRestrictedPreacherNoteField(entry.fieldKey)) {
      skipped += 1;
      continue;
    }
    const key = `${entry.itemId}:${field}`;
    if (!targets.has(key)) {
      // A value the store may have cut short cannot be restored faithfully: leave the field as it is.
      const value = entry.beforeValue ?? '';
      targets.set(key, value.length >= STORED_VALUE_MAX ? null : { itemId: entry.itemId, field, value });
    }
    latest.set(key, entry);
  }

  const writes: SaveFieldInput[] = [];
  for (const [key, target] of targets) {
    if (!target) {
      skipped += 1;
      continue;
    }
    const activity = plan.activities.find((a) => a.id === target.itemId);
    const kind = resolveFieldKind(target.field, plan.columns);
    if (!activity || !kind) {
      skipped += 1;
      continue;
    }
    const newest = latest.get(key);
    const planIsCurrent = Object.hasOwn(activity.fields, target.field) && !(newest && Date.parse(newest.changedAt) > loadedAt);
    const current = planIsCurrent ? activity.fields[target.field] : (newest?.afterValue ?? null);
    // A newer value the store may have cut short is no safe base: leave the field as it is.
    if (!planIsCurrent && (current ?? '').length >= STORED_VALUE_MAX) {
      skipped += 1;
      continue;
    }
    if (fieldValuesEqual(kind, current, target.value)) continue;
    writes.push({ channelId: plan.channelId, itemId: target.itemId, field: target.field, baseValue: current, value: target.value });
  }
  return { writes, skipped };
}
