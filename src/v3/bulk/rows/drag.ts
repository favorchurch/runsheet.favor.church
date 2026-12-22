/** The rows' edges, top to bottom, as the screen shows them now. */
export interface RowEdge {
  top: number;
  bottom: number;
}

/**
 * The row a dragged row lands on for a pointer at `y` (issue 351 R1): the row under it, the first row above the
 * table and the last below it. -1 with no rows.
 */
export function dropIndex(y: number, rows: readonly RowEdge[]): number {
  if (rows.length === 0) return -1;
  const at = rows.findIndex((row) => y < row.bottom);
  return at < 0 ? rows.length - 1 : at;
}

/** Where the 4px line goes on the target row: under it when the row moves down, over it when it moves up. */
export function dropEdge(from: number, to: number): 'before' | 'after' | null {
  return to === from ? null : to > from ? 'after' : 'before';
}
