import { APPLY_DELETE_FIELD_KEY, APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import { RESET_MARK_FIELD_KEY } from '@/lib/v3/reset/types';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry, V3PresenceEntry } from '@/lib/v3/store/types';
import { readableSummary, type PlanLike } from '@/v3/history/summary';
import type { WorkspaceChange, WorkspaceChanges } from '@/v3/workspace/types';

/** Poll every 5 s while the service is on screen, once a minute while the tab is hidden. */
export const POLL_VISIBLE_MS = 5_000;
export const POLL_HIDDEN_MS = 60_000;
/** Failed polls back off by doubling, up to this. */
export const POLL_MAX_MS = 60_000;
/** The change log's field key for a change to the order of the activities. */
export const ORDER_FIELD = 'ORDER';

/** How long the "who changed what" toast stays. */
export const LANDED_TOAST_MS = 8_000;

export function pollDelay(visible: boolean, failures: number): number {
  const base = visible ? POLL_VISIBLE_MS : POLL_HIDDEN_MS;
  if (failures <= 0) return base;
  return Math.max(base, Math.min(base * 2 ** failures, POLL_MAX_MS));
}

/** "just now", "12 min ago", "3 h ago", "2 d ago"; empty for an unreadable time. */
export function relativeTime(iso: string, nowMs: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return '';
  const seconds = Math.max(0, Math.round((nowMs - at) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

/** "Paolo Reyes" -> "PR", "Hannah" -> "HA". A closing " (with <assistant>)" is not part of the person's name. */
export function initials(name: string): string {
  const words = name.trim().replace(/ \(with [^()]*\)$/, '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** Newest first: higher revision, then later entry in the same save. */
export function newestFirst(a: V3ChangeLogEntry, b: V3ChangeLogEntry): number {
  return b.revision - a.revision || b.entryIndex - a.entryIndex;
}

/** What an apply or a reset logs about itself, not about the runsheet: its way back, the link on each delete, its end. */
export function isApplyRecord({ fieldKey }: Pick<V3ChangeLogEntry, 'fieldKey'>): boolean {
  return fieldKey === APPLY_POINT_FIELD_KEY || fieldKey === APPLY_DELETE_FIELD_KEY || fieldKey === RESET_MARK_FIELD_KEY;
}

/** The resets and put backs that were given up before they wrote anything: their mark says so, by revision. */
export function givenUpResets(entries: readonly V3ChangeLogEntry[]): Set<number> {
  return new Set(entries.flatMap((entry) => (entry.fieldKey === RESET_MARK_FIELD_KEY && entry.beforeValue === 'void' ? [Number(entry.afterValue)] : [])));
}

/**
 * The entries that tell of a change to the runsheet: without the records of an apply or a reset, and without a
 * reset that was given up. Give it the log as it was read, since only the marks in it say which those are.
 */
export function changesOnly(entries: readonly V3ChangeLogEntry[]): V3ChangeLogEntry[] {
  const gone = givenUpResets(entries);
  return entries.filter((entry) => !isApplyRecord(entry) && !gone.has(entry.revision));
}

/** Changes made by someone other than `selfPersonId`. Unknown self: nothing counts as remote. */
export function remoteEntries(entries: readonly V3ChangeLogEntry[], selfPersonId: number | null): V3ChangeLogEntry[] {
  if (selfPersonId === null) return [];
  return changesOnly(entries).filter((entry) => entry.actorPersonId !== selfPersonId);
}

/** Merges two entry lists without duplicates, newest first. */
export function mergeEntries(a: readonly V3ChangeLogEntry[], b: readonly V3ChangeLogEntry[]): V3ChangeLogEntry[] {
  const byId = new Map<number, V3ChangeLogEntry>();
  for (const entry of [...a, ...b]) byId.set(entry.id, entry);
  return Array.from(byId.values()).sort(newestFirst);
}

function titleOf(activities: readonly PlanActivity[], itemId: number | null): string | null {
  if (itemId === null) return null;
  const activity = activities.find((a) => a.id === itemId);
  return activity ? activity.titleText || 'Untitled activity' : null;
}

/**
 * The unseen changes as the workspace shows them: one entry per changed activity (its newest
 * change), plus one per change that is not on an activity still in the plan. Newest first. `plan`
 * names the fields in each line.
 */
export function toWorkspaceChanges(
  entries: readonly V3ChangeLogEntry[],
  plan: PlanLike,
  nowMs: number,
): WorkspaceChanges | undefined {
  if (entries.length === 0) return undefined;
  const sorted = [...entries].sort(newestFirst);
  const seenItems = new Set<number>();
  const items: WorkspaceChange[] = [];
  for (const entry of sorted) {
    const title = titleOf(plan.activities, entry.itemId);
    if (title !== null && entry.itemId !== null) {
      if (seenItems.has(entry.itemId)) continue;
      seenItems.add(entry.itemId);
    }
    items.push({
      ...(title !== null && entry.itemId !== null ? { itemId: entry.itemId } : {}),
      title: title ?? 'Runsheet',
      text: readableSummary(entry, plan),
      when: relativeTime(entry.changedAt, nowMs),
      by: entry.actorDisplayName,
    });
  }
  return { items };
}

function listNames(names: readonly string[]): string {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]} and ${names.length - 1} others`;
}

/** Toast for changes that just landed: "Paolo Reyes changed MC2." A move of the order reads "moved". */
export function landedMessage(entries: readonly V3ChangeLogEntry[], activities: readonly PlanActivity[]): string | null {
  if (entries.length === 0) return null;
  const sorted = [...entries].sort(newestFirst);
  const actors = Array.from(new Set(sorted.map((e) => e.actorDisplayName || 'Someone')));
  const titles = Array.from(
    new Set(sorted.map((e) => titleOf(activities, e.itemId)).filter((t): t is string => t !== null)),
  );
  const what =
    titles.length === 0
      ? 'the runsheet'
      : titles.length <= 2
        ? titles.join(' and ')
        : `${titles[0]} and ${titles.length - 1} more`;
  const verb = sorted.every((e) => e.fieldKey === ORDER_FIELD) ? 'moved' : 'changed';
  return `${listNames(actors)} ${verb} ${what}.`;
}

/** Everyone else active on the service, one entry per person. */
export function otherPeople(presence: readonly V3PresenceEntry[], selfPersonId: number | null): V3PresenceEntry[] {
  const byPerson = new Map<number, V3PresenceEntry>();
  for (const entry of presence) {
    if (entry.personId === selfPersonId) continue;
    const known = byPerson.get(entry.personId);
    if (!known || (known.mode !== 'editing' && entry.mode === 'editing')) byPerson.set(entry.personId, entry);
  }
  return Array.from(byPerson.values());
}

/** Activity id -> "Paolo Reyes" (or "Paolo Reyes and Hannah Lim") for others with it open. */
export function editingByItem(presence: readonly V3PresenceEntry[], selfPersonId: number | null): Record<number, string> {
  const names = new Map<number, string[]>();
  for (const entry of otherPeople(presence, selfPersonId)) {
    if (entry.mode !== 'editing' || entry.editingItemId === null) continue;
    names.set(entry.editingItemId, [...(names.get(entry.editingItemId) ?? []), entry.displayName]);
  }
  return Object.fromEntries(Array.from(names, ([id, list]) => [id, listNames(list)]));
}
