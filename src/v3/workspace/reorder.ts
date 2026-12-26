import type { MoveDirection, PlanActivity } from '@/lib/v3/plan/types';
import { formatClock, retime } from './model';

/**
 * Reordering (SPEC 14.5): the decisions that need no DOM. The drag, the state and the saves call
 * these with measurements and plain rows, so each rule can be read and tested on its own.
 */

export const REORDERING = 'Reordering';
export const DROP_TO_CANCEL = 'Drop here to cancel';
export const RELEASE_TO_CANCEL = 'Release to cancel';
export const REORDER_ON = 'Reordering is on. Select a row, then use Move up and Move down.';
export const REORDER_OFF = 'Reordering is off.';
export const MOVE_CANCELLED = 'Move cancelled.';

/** The lifted row detaches to this scale under 900 (edge to edge rows) and grows to the other from 900. */
export const LIFT_SCALE_NARROW = 0.97;
export const LIFT_SCALE_WIDE = 1.02;
/** Near the top or bottom edge the page scrolls, up to this many px a frame. */
export const MAX_EDGE_SCROLL = 14;
/** The band at each edge where autoscroll runs, in px. It reaches full speed at the very edge. */
export const EDGE_ZONE = 64;

export const liftScale = (wide: boolean) => (wide ? LIFT_SCALE_WIDE : LIFT_SCALE_NARROW);

/** A copy of the rows with the one at `from` moved to `to` (clamped to the list). */
export function moveTo<T>(rows: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= rows.length) return [...rows];
  const next = [...rows];
  const [row] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, row);
  return next;
}

/** One row's move, with the rows it passed, nearest first, in the order as it stood then. */
export interface RowMove {
  id: number;
  direction: MoveDirection;
  passed: number[];
}

/**
 * The moves that take `before` to `after`, one row at a time, where only the rows in `moved` changed place.
 * Each is made on the order the one before it left, so undoing them newest first gives `before` exactly, also
 * when rows crossed each other. A row in only one of the two orders (removed or added) is left out.
 */
export function movesBetween(before: readonly number[], after: readonly number[], moved: ReadonlySet<number>): RowMove[] {
  const target = after.filter((id) => before.includes(id));
  let order = before.filter((id) => after.includes(id));
  /** The rows that already read in `after`'s order. */
  const placed = new Set(order.filter((id) => !moved.has(id)));
  const moves: RowMove[] = [];
  target.forEach((id, index) => {
    if (placed.has(id)) return;
    const above = target.slice(0, index).reverse().find((other) => placed.has(other));
    const from = order.indexOf(id);
    const to = above === undefined ? 0 : order.filter((other) => other !== id).indexOf(above) + 1;
    placed.add(id);
    if (to === from) return;
    const passed = to > from ? order.slice(from + 1, to + 1) : order.slice(to, from).reverse();
    order = moveTo(order, from, to);
    moves.push({ id, direction: to > from ? 'down' : 'up', passed });
  });
  return moves;
}

/** The single-step moves (the existing move path) that take a row from one position to another. */
export function stepsBetween(from: number, to: number): MoveDirection[] {
  return Array.from({ length: Math.abs(to - from) }, () => (to > from ? 'down' : 'up'));
}

export interface SlotRow {
  top: number;
  height: number;
}

/**
 * Where the lifted row lands: the number of other rows whose centre is above the lifted row's
 * centre. Rows are measured where they were before the drag, in document order.
 */
export function slotIndex(rows: readonly SlotRow[], from: number, centre: number): number {
  let index = 0;
  rows.forEach((row, i) => {
    if (i !== from && row.top + row.height / 2 < centre) index += 1;
  });
  return index;
}

/** How far a neighbour slides (px, positive is down) to open the slot for a row moving from `from` to `to`. */
export function slotShift(i: number, from: number, to: number, liftedHeight: number): number {
  if (i === from) return 0;
  if (from < to && i > from && i <= to) return -liftedHeight;
  if (to < from && i >= to && i < from) return liftedHeight;
  return 0;
}

/**
 * Autoscroll speed in px a frame (negative scrolls up). Zero over the header, which is the cancel
 * zone, and in the middle of the page. Ramps to the 14 px maximum at the very edge.
 */
export function edgeScroll(y: number, top: number, bottom: number): number {
  if (y < top) return 0;
  const up = top + EDGE_ZONE - y;
  if (up > 0) return -Math.min(MAX_EDGE_SCROLL, (MAX_EDGE_SCROLL * up) / EDGE_ZONE);
  const down = y - (bottom - EDGE_ZONE);
  if (down > 0) return Math.min(MAX_EDGE_SCROLL, (MAX_EDGE_SCROLL * down) / EDGE_ZONE);
  return 0;
}

/** Releasing with the finger above the header's bottom edge cancels the drag. */
export const overCancelZone = (y: number, headerBottom: number) => y < headerBottom;

export interface TimeChange {
  /** The start time before the move, "9:15 AM". */
  was: string;
  /** Earlier shows an up arrow, later a down arrow. */
  direction: 'earlier' | 'later';
}

/** The rows whose start time differs between two orders (durations never change), by activity id. */
export function timeChanges(before: readonly PlanActivity[], after: readonly PlanActivity[], serviceStartMinutes: number): Map<number, TimeChange> {
  const was = new Map(retime(before, serviceStartMinutes).map((row) => [row.id, row.plannedStartMinutes]));
  const changes = new Map<number, TimeChange>();
  for (const row of retime(after, serviceStartMinutes)) {
    const old = was.get(row.id);
    if (old === undefined || old === row.plannedStartMinutes) continue;
    changes.set(row.id, { was: formatClock(old), direction: row.plannedStartMinutes < old ? 'earlier' : 'later' });
  }
  return changes;
}

/** The rows as they would read with `from` moved to `to`: new order, new start times, and what changed. */
export function previewMove(rows: readonly PlanActivity[], from: number, to: number, serviceStartMinutes: number) {
  const order = retime(moveTo(rows, from, to), serviceStartMinutes);
  return { order, changes: timeChanges(rows, order, serviceStartMinutes) };
}

/** "MC1 moved to position 2 of 13. Starts 8:10 AM." */
export function movedMessage(title: string, position: number, total: number, startMinutes: number): string {
  return `${title} moved to position ${position} of ${total}. Starts ${formatClock(startMinutes)}.`;
}

/** "Undid the move of MC1. It is at position 8 of 13. Starts 9:15 AM." */
export function undoneMessage(title: string, position: number, total: number, startMinutes: number): string {
  return `Undid the move of ${title}. It is at position ${position} of ${total}. Starts ${formatClock(startMinutes)}.`;
}

/** The ids as one comparable string: two orders are the same when their keys are. */
export const orderKey = (ids: readonly number[]) => ids.join(',');
