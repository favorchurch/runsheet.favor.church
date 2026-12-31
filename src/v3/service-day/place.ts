import type { PlanActivity } from '@/lib/v3/plan/types';
import type { ZoomStore } from '@/v3/bulk/zoom/zoomStore';
import type { TeamViewId } from '@/v3/workspace/model';
import { parseView } from '@/v3/workspace/viewParam';
import { sameDay, serviceOf } from './day';

/** An activity as another service of the day would know it. */
export interface RowName {
  siblingKey?: string;
  title: string;
  /** How many activities of that title come before it. */
  nth: number;
}

export interface GridPlace {
  /** The selected cell. */
  selected: { row: RowName; column: string } | null;
  /** The first activity in view, and how far down the screen it is. */
  row: RowName | null;
  top: number;
  scrollTop: number;
  scrollLeft: number;
}

/** Where a person is in a service, taken along when they switch to another one of the day (issue 670). */
export interface Place {
  layout: 'timeline' | 'bulk';
  team: TeamViewId;
  zoom: ZoomStore;
  /** Cards: the first activity in view and its top. Null at the top of the page. */
  cards: { row: RowName; top: number } | null;
  table: GridPlace | null;
}

/** A place left longer ago than this was not left by a switch. */
const SWITCH_MS = 20_000;

let reader: { channelId: number; read: () => Place } | null = null;
let left: { channelId: number; place: Place; at: number } | null = null;

/** The open service says where the person is. Returns the way to stop, which keeps their last place. */
export function trackPlace(channelId: number, read: () => Place): () => void {
  const mine = { channelId, read };
  reader = mine;
  return () => {
    left = { channelId, place: read(), at: Date.now() };
    if (reader === mine) reader = null;
  };
}

/** The place to open this service at: that of the service of the same day being switched from. */
export function placeFor(channelId: number): Place | null {
  // The next service is first drawn while the one being left is still on screen.
  if (reader && reader.channelId !== channelId) return sameDay(reader.channelId, channelId) ? reader.read() : null;
  if (!left || left.channelId === channelId || Date.now() - left.at > SWITCH_MS || !sameDay(left.channelId, channelId)) return null;
  return left.place;
}

/** The view to open in: the address's where it is this service's already (Back), else the one being switched from. */
export function layoutFor(channelId: number): 'timeline' | 'bulk' {
  if (typeof window === 'undefined') return 'timeline';
  const place = placeFor(channelId);
  if (!place) return 'timeline';
  if (serviceOf(window.location.href) === channelId) return parseView(window.location.search).view === 'bulk' ? 'bulk' : 'timeline';
  return place.layout;
}

const titleOf = (row: PlanActivity) => row.titleText.trim().toLowerCase();

export function rowName(rows: readonly PlanActivity[], id: number): RowName | null {
  const at = rows.findIndex((row) => row.id === id);
  if (at < 0) return null;
  const title = titleOf(rows[at]);
  return { siblingKey: rows[at].siblingKey, title, nth: rows.slice(0, at).filter((row) => titleOf(row) === title).length };
}

/** The same activity in another service: by its shared key, else by its title. */
export function findRow(rows: readonly PlanActivity[], name: RowName): number {
  const shared = name.siblingKey ? rows.findIndex((row) => row.siblingKey === name.siblingKey) : -1;
  if (shared >= 0 || !name.title) return shared;
  const titled = rows.flatMap((row, at) => (titleOf(row) === name.title ? [at] : []));
  return titled[name.nth] ?? titled[0] ?? -1;
}
