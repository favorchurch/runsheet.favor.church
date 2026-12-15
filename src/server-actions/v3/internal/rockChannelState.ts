import 'server-only';

import type { V3ChangeEntryInput } from '@/lib/v3/store/types';
import { rockGet } from '@/server-actions/internal/rockFetch';

/** Change log field key for an item's `ContentChannelItem.Title`. */
export const ROCK_TITLE_FIELD_KEY = 'Title';
/** Change log field key for an item's `ContentChannelItem.Order`. */
export const ROCK_ORDER_FIELD_KEY = 'Order';

/** One runsheet item as Rock stores it: the only trusted source for history values. */
export interface RockItemState {
  id: number;
  title: string;
  order: number;
  /** Attribute key to raw stored `Value`. */
  values: Record<string, string>;
}

export type RockChannelState = Map<number, RockItemState>;

interface RawRockItem {
  Id?: number;
  Title?: string | null;
  Order?: number | null;
  AttributeValues?: Record<string, { Value?: string | null } | null> | null;
}

/** Reads every item of a channel, with raw attribute values, straight from Rock (no cache). */
export async function fetchRockChannelState(channelId: number): Promise<RockChannelState> {
  const raw = (await rockGet(
    '/ContentChannelItems',
    {
      $filter: `ContentChannelId eq ${channelId}`,
      $orderby: 'Order asc',
      loadAttributes: 'simple',
      $top: 5000,
    },
    true,
  )) as RawRockItem[] | null;

  const state: RockChannelState = new Map();
  for (const item of Array.isArray(raw) ? raw : []) {
    const id = item?.Id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) continue;
    const values: Record<string, string> = {};
    for (const [key, entry] of Object.entries(item.AttributeValues ?? {})) {
      values[key] = entry?.Value ?? '';
    }
    state.set(id, { id, title: item.Title ?? '', order: item.Order ?? 0, values });
  }
  return state;
}

/** The value Rock holds for one item field, or null when the item or field does not exist. */
export function readRockFieldValue(item: RockItemState | undefined, fieldKey: string): string | null {
  if (!item) return null;
  if (fieldKey === ROCK_TITLE_FIELD_KEY) return item.title;
  if (fieldKey === ROCK_ORDER_FIELD_KEY) return String(item.order);
  return Object.prototype.hasOwnProperty.call(item.values, fieldKey) ? item.values[fieldKey] : null;
}

function fieldKeysOf(item: RockItemState | undefined): string[] {
  return item ? [ROCK_TITLE_FIELD_KEY, ROCK_ORDER_FIELD_KEY, ...Object.keys(item.values)] : [];
}

/**
 * Item id to the field keys a save wrote for it, or `null` for every field (a created or deleted
 * row, or a full-row save).
 */
export type RockSaveScope = Map<number, ReadonlySet<string> | null>;

/**
 * Change entries between two Rock reads of a channel, limited to the items and fields in `scope`
 * so a concurrent editor's change to other fields is not attributed to this save. Values and
 * labels come only from Rock, so a caller cannot put text into history that Rock does not hold.
 */
export function diffRockChannelStates(
  before: RockChannelState,
  after: RockChannelState,
  scope: RockSaveScope,
): V3ChangeEntryInput[] {
  const entries: V3ChangeEntryInput[] = [];
  const ids = [...scope.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const prev = before.get(id);
    const next = after.get(id);
    if (!prev && !next) continue;
    const itemLabel = next?.title ?? prev?.title ?? null;
    const fields = scope.get(id);
    const keys = [...new Set([...fieldKeysOf(prev), ...fieldKeysOf(next)])].filter((key) => !fields || fields.has(key));
    for (const fieldKey of keys) {
      // Order on a created or deleted row is implied by the row itself.
      if (fieldKey === ROCK_ORDER_FIELD_KEY && (!prev || !next)) continue;
      // Null when the item or field is absent on that side (a created or deleted row).
      const beforeValue = readRockFieldValue(prev, fieldKey);
      const afterValue = readRockFieldValue(next, fieldKey);
      if ((beforeValue ?? '') === (afterValue ?? '')) continue;
      entries.push({ itemId: id, fieldKey, beforeValue, afterValue, itemLabel });
    }
  }
  return entries;
}

/** A version snapshot built from Rock's state, ordered as the runsheet shows it. */
export function buildRockChannelSnapshot(state: RockChannelState): Record<string, unknown> {
  const items = [...state.values()]
    .sort((a, b) => a.order - b.order || a.id - b.id)
    .map((item) => ({ id: item.id, title: item.title, order: item.order, attributeValues: { ...item.values } }));
  return { items };
}
