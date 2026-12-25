import 'server-only';

import { createHash } from 'crypto';
import { personNames } from '@/lib/v3/apply/fit';
import { matchApplyRows, type MatchRow } from '@/lib/v3/apply/match';
import { isApplyPair } from '@/lib/v3/apply/targets';
import type { ApplyChange } from '@/lib/v3/apply/types';
import { canonicalFieldKey, resolveFieldKind, validateFieldValue } from '@/lib/v3/plan/fields';
import { buildServicePlan, isRosterRow } from '@/lib/v3/plan/planModel';
import type { PlanColumn, PlanFieldKind } from '@/lib/v3/plan/types';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { looksLikePersonKey, readChannelRows, storedRaw, storedValue, type PlanWriteContext, type RockItem } from '@/server-actions/v3/plan/operations';

export const NOT_A_TARGET = 'You cannot apply changes to this service.';

/**
 * Edit access to both services, and the same campus and day, decided from their live names. Every
 * apply action starts here: nothing the client says about a target is trusted.
 */
export async function gateApplyPair(sourceChannelId: number, targetChannelId: number) {
  const [source, target] = await Promise.all([
    requireV3ChannelEditAccess(sourceChannelId),
    requireV3ChannelEditAccess(targetChannelId),
  ]);
  if (!source.allowed || !target.allowed) return null;
  const sourceService = { channelId: sourceChannelId, name: source.channelName };
  const targetService = { channelId: targetChannelId, name: target.channelName };
  if (!isApplyPair(sourceService, targetService)) return null;
  const ctx: PlanWriteContext = { channelId: targetChannelId, actor: target.actor };
  return { source: sourceService, target: targetService, ctx };
}

/** Why a change can never be written to a target with these columns, or null. */
export function refusal(change: ApplyChange, columns: readonly PlanColumn[], sourceRows: readonly MatchRow[]): string | null {
  if (change.kind === 'delete') {
    return sourceRows.some((row) => row.id === change.itemId) ? 'This activity has not been deleted.' : null;
  }
  const kind = resolveFieldKind(canonicalFieldKey(change.field), columns);
  return kind ? validateFieldValue(kind, change.after) : 'This field cannot be applied to this service.';
}

/** The activities of the source as they are now, read from Rock without the shared cache. */
async function readSourceRows(channelId: number): Promise<MatchRow[]> {
  const { details, rowLineage } = await loadSharedPlanDetails(channelId, true);
  return details.items
    .filter((row) => !isRosterRow(row))
    .map((row) => ({ id: row.id as number, title: row.title, siblingKey: rowLineage?.[row.id as number] }));
}

export interface LiveCell {
  kind: PlanFieldKind;
  /** The stored value, as names for a person cell. */
  value: string;
  /** What the change log records as "before": the stored value as displayed. Never sent to the client. */
  stored: string;
  /** What the sheet holds to tell this value apart: `value`, or a token of a stored person key. */
  seen: string;
  /** A person cell's stored attribute value (a key, text or ''), which only the server sees. A save compares it. */
  raw?: string;
}

function personKeyToken(key: string): string {
  return `person:${createHash('sha256').update(key).digest('hex')}`;
}

function liveCellOf(item: RockItem, kind: PlanFieldKind, key: string, shown: string): LiveCell {
  const { display } = storedValue(item, kind, key);
  if (kind !== 'person') return { kind, value: display, stored: display, seen: display };
  const value = personNames(looksLikePersonKey(display.trim()) ? shown : display);
  const raw = storedRaw(item, key).trim();
  return { kind, value, stored: display, seen: personNames(raw) === raw ? value : personKeyToken(raw), raw };
}

export interface LiveActivity extends MatchRow {
  /** Every editable field of the activity. */
  cells: Map<string, LiveCell>;
  /** Of every stored value, so a delete can tell that nothing changed. */
  fingerprint: string;
  item: RockItem;
}

/** The fingerprint these values have under `itemId`, so a copy made under a new id can be recognised. */
export function fingerprintOf(itemId: number, item: RockItem, keys: Iterable<string>): string {
  return createHash('sha256')
    .update(JSON.stringify([itemId, item.Title ?? '', [...keys].map((key) => [key, storedRaw(item, key)])]))
    .digest('hex');
}

/**
 * What the sheet holds for a delete: the activity's fingerprint, then the ids of any others that held
 * exactly the same, so one of those is not later taken for this activity put back.
 */
export function deleteSeen(activity: LiveActivity, activities: LiveTarget['activities']): string {
  const twins = [...activities.values()]
    .filter((other) => other.id !== activity.id && fingerprintOf(activity.id, other.item, other.cells.keys()) === activity.fingerprint)
    .map((other) => other.id);
  return twins.length > 0 ? `${activity.fingerprint}~${twins.join(',')}` : activity.fingerprint;
}

/** A list that is not exactly what deleteSeen writes names no one, so it excuses nothing. */
export function parseDeleteSeen(seen: string): { fingerprint: string; twins: Set<number> } {
  const [fingerprint] = seen.split('~', 1);
  const list = seen.slice(fingerprint.length);
  return { fingerprint, twins: new Set(/^~\d+(,\d+)*$/.test(list) ? list.slice(1).split(',').map(Number) : []) };
}

export interface LiveTarget {
  columns: PlanColumn[];
  activities: Map<number, LiveActivity>;
  rows: RockItem[];
}

/**
 * A target's activities, read from Rock without the shared cache. Which fields exist is what
 * buildServicePlan gives an editor; their values are read the way a save compares them.
 */
export async function readLiveTarget(channelId: number): Promise<LiveTarget> {
  const [{ details, rowLineage }, rows] = await Promise.all([loadSharedPlanDetails(channelId, true), readChannelRows(channelId)]);
  const plan = buildServicePlan({ details, canEdit: true, roster: null });
  const items = new Map(rows.map((row) => [row.Id, row]));
  const activities = new Map<number, LiveActivity>();
  for (const activity of plan.activities) {
    const item = items.get(activity.id);
    if (!item) continue;
    const cells = new Map<string, LiveCell>();
    for (const key of Object.keys(activity.fields).sort()) {
      const kind = resolveFieldKind(key, plan.columns);
      if (!kind) continue;
      cells.set(key, liveCellOf(item, kind, key, activity.fields[key]));
    }
    const fingerprint = fingerprintOf(activity.id, item, cells.keys());
    activities.set(activity.id, { id: activity.id, title: activity.title, siblingKey: rowLineage?.[activity.id], cells, fingerprint, item });
  }
  return { columns: plan.columns, activities, rows };
}

/** Both services read afresh, and their activities matched as the source was before the changes. */
export async function readPair(sourceChannelId: number, targetChannelId: number, changes: readonly ApplyChange[]) {
  const [sourceRows, target] = await Promise.all([readSourceRows(sourceChannelId), readLiveTarget(targetChannelId)]);
  return { sourceRows, target, matches: matchApplyRows(sourceRows, targetChannelId, [...target.activities.values()], changes) };
}
