export interface OrderedRow {
  id: number;
  order: number;
}

export interface OrderUpdate {
  id: number;
  order: number;
}

/** Rows in runsheet order (Rock Order, then Id for ties). */
export function sortRows<T extends OrderedRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.order - b.order || a.id - b.id);
}

/** Makes orders strictly increasing along the sequence, changing as few rows as possible. */
function settle(sequence: OrderedRow[], original: ReadonlyMap<number, number>): OrderUpdate[] {
  let previous = Number.NEGATIVE_INFINITY;
  for (const row of sequence) {
    if (row.order <= previous) row.order = previous + 1;
    previous = row.order;
  }
  return sequence.filter((row) => original.get(row.id) !== row.order).map(({ id, order }) => ({ id, order }));
}

/**
 * Where a new row goes when inserted at `index` (0 = top, rows.length = end) of the sorted rows,
 * and which existing rows must move down to make room.
 */
export function planInsertAt(rows: readonly OrderedRow[], index: number): { order: number; updates: OrderUpdate[] } {
  const sorted = sortRows(rows);
  const at = Math.min(Math.max(Math.trunc(index), 0), sorted.length);
  const order =
    at === 0 ? Math.max(0, (sorted[0]?.order ?? 1) - 1) : sorted[at - 1].order + 1;

  const original = new Map(sorted.map((row) => [row.id, row.order]));
  const sequence = sorted.map((row) => ({ ...row }));
  const marker = { id: Number.NaN, order };
  sequence.splice(at, 0, marker);
  const updates = settle(sequence, original).filter((update) => !Number.isNaN(update.id));
  return { order: marker.order, updates };
}

/**
 * Moves an activity past its nearest `places` neighbours above or below, skipping rows `isMovable` rejects
 * (the hidden `Roster:` rows, which stay where they are). Returns null when the row is missing or the edge is nearer.
 */
export function planMove(
  rows: readonly OrderedRow[],
  itemId: number,
  direction: 'up' | 'down',
  isMovable: (row: OrderedRow) => boolean = () => true,
  places = 1,
): OrderUpdate[] | null {
  const sorted = sortRows(rows).map((row) => ({ ...row }));
  let index = sorted.findIndex((row) => row.id === itemId);
  if (index < 0) return null;

  const original = new Map(sorted.map((row) => [row.id, row.order]));
  const step = direction === 'up' ? -1 : 1;
  for (let place = 0; place < places; place++) {
    let neighbour = index + step;
    while (neighbour >= 0 && neighbour < sorted.length && !isMovable(sorted[neighbour])) neighbour += step;
    if (neighbour < 0 || neighbour >= sorted.length) return null;
    const moving = sorted[index];
    const other = sorted[neighbour];
    [moving.order, other.order] = [other.order, moving.order];
    sorted[index] = other;
    sorted[neighbour] = moving;
    index = neighbour;
  }
  return settle(sorted, original);
}
