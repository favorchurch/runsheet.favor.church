/**
 * Places in a runsheet for the one Save (runsheet 542). A move names the row a row ends up under, so
 * sending it twice does not move it twice.
 */
import { planInsertAt, sortRows, type OrderedRow, type OrderUpdate } from '../ordering';

/** Rows in runsheet order; ties go the way the draft saw them, as a half-written move leaves them. */
export function orderedIds(rows: readonly OrderedRow[], baseOrder: readonly number[]): number[] {
  const base = new Map(baseOrder.map((id, index) => [id, index]));
  const at = (id: number) => base.get(id) ?? Number.MAX_SAFE_INTEGER;
  return [...rows].sort((a, b) => a.order - b.order || at(a.id) - at(b.id) || a.id - b.id).map((row) => row.id);
}

/** Length of the longest increasing run, gaps allowed. */
function longestRise(values: readonly number[]): number {
  const tails: number[] = [];
  for (const value of values) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (tails[mid] < value) low = mid + 1;
      else high = mid;
    }
    tails[low] = value;
  }
  return tails.length;
}

/**
 * Whether someone else has moved `id` since the draft was made: the most rows that still stand in the
 * draft's order can be had without it. Rows added or deleted since do not count, nor do `own`, the
 * rows the draft itself moves.
 */
export function movedByOthers(currentIds: readonly number[], baseOrder: readonly number[], id: number, own: ReadonlySet<number>): boolean {
  const base = new Map(baseOrder.map((rowId, index) => [rowId, index]));
  if (!base.has(id)) return false;
  const kept = currentIds.filter((rowId) => base.has(rowId) && (rowId === id || !own.has(rowId)));
  if (!kept.includes(id)) return false;
  const places = (list: number[]) => list.map((rowId) => base.get(rowId)!);
  return longestRise(places(kept)) === longestRise(places(kept.filter((rowId) => rowId !== id)));
}

/** The row directly above `id` among those `counts` accepts, or null when it is first. */
export function rowAbove(currentIds: readonly number[], id: number, counts: (rowId: number) => boolean): number | null {
  for (let i = currentIds.indexOf(id) - 1; i >= 0; i--) if (counts(currentIds[i])) return currentIds[i];
  return null;
}

/**
 * An anchor someone else has deleted gives way to the nearest row above it, as the draft saw them, that
 * is still there (null: none, the top). Undefined for a row the draft never saw: nothing says where it was.
 */
export function anchorOrAbove(anchor: number, present: ReadonlySet<number>, baseOrder: readonly number[]): number | null | undefined {
  if (present.has(anchor)) return anchor;
  const from = baseOrder.indexOf(anchor);
  if (from < 0) return undefined;
  for (let i = from - 1; i >= 0; i--) if (present.has(baseOrder[i])) return baseOrder[i];
  return null;
}

/**
 * The writes that put `id` directly under `anchor` (null: above the first row `isShown` accepts).
 * `pushed` go first and `moved` last: no half-written state then reorders the other rows.
 */
export function planPlace(
  rows: readonly OrderedRow[],
  id: number,
  anchor: number | null,
  isShown: (rowId: number) => boolean,
): { pushed: OrderUpdate[]; moved: OrderUpdate } {
  const others = sortRows(rows).filter((row) => row.id !== id);
  const found = anchor === null ? others.findIndex((row) => isShown(row.id)) : others.findIndex((row) => row.id === anchor) + 1;
  const { order, updates } = planInsertAt(others, found < 0 ? others.length : found);
  return { pushed: updates, moved: { id, order } };
}

/**
 * The order the draft shows: each of `anchors`, in the given order, goes directly under its anchor
 * (null, or an anchor not there: above the first row `isShown` accepts).
 */
export function arrange<T>(ids: readonly T[], anchors: ReadonlyArray<readonly [T, T | null]>, isShown: (id: T) => boolean): T[] {
  const moving = new Set(anchors.map(([id]) => id));
  const out = ids.filter((id) => !moving.has(id));
  for (const [id, anchor] of anchors) {
    const after = anchor === null ? -1 : out.indexOf(anchor);
    const top = out.findIndex(isShown);
    out.splice(after >= 0 ? after + 1 : top < 0 ? out.length : top, 0, id);
  }
  return out;
}

/** The refs of `anchors` with each row's anchor before it, or null when two rows wait on each other. */
export function anchorsFirst<T>(anchors: ReadonlyMap<T, T | null>): T[] | null {
  const done = new Set<T>();
  const out: T[] = [];
  for (const start of anchors.keys()) {
    const chain: T[] = [];
    const seen = new Set<T>();
    for (let ref: T | null = start; ref !== null && anchors.has(ref) && !done.has(ref); ref = anchors.get(ref)!) {
      if (seen.has(ref)) return null;
      seen.add(ref);
      chain.push(ref);
    }
    for (const ref of chain.reverse()) {
      done.add(ref);
      out.push(ref);
    }
  }
  return out;
}
