import type { PlanActivity } from '@/lib/v3/plan/types';
import type { CellAt } from '../cells';
import type { TableColumn } from '../layout';

/** A cell by activity and column key, so it stays the same cell when a reload or a move changes its place. */
export interface CellKey {
  id: number;
  key: string;
}

/** A block of cells (issue 671 A): the cell it started from and the opposite corner. */
export interface CellBlock {
  anchor: CellKey;
  corner: CellKey;
}

/** Where a block is in the table now, both ends included. */
export interface BlockRect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

type Rows = readonly Pick<PlanActivity, 'id' | 'titleText'>[];
type Columns = readonly Pick<TableColumn, 'key' | 'label'>[];

export const cellKeyAt = (at: CellAt, rows: Rows, columns: Columns): CellKey => ({ id: rows[at.row].id, key: columns[at.col].key });

export function findCell(cell: CellKey, rows: Rows, columns: Columns): CellAt | null {
  const row = rows.findIndex((activity) => activity.id === cell.id);
  const col = columns.findIndex((column) => column.key === cell.key);
  return row < 0 || col < 0 ? null : { row, col };
}

export const rectBetween = (a: CellAt, b: CellAt): BlockRect => ({
  r0: Math.min(a.row, b.row),
  r1: Math.max(a.row, b.row),
  c0: Math.min(a.col, b.col),
  c1: Math.max(a.col, b.col),
});

/** Null when an end is no longer in the table. */
export function blockRect(block: CellBlock, rows: Rows, columns: Columns): BlockRect | null {
  const anchor = findCell(block.anchor, rows, columns);
  const corner = findCell(block.corner, rows, columns);
  return anchor && corner ? rectBetween(anchor, corner) : null;
}

export const isOneCell = (rect: BlockRect) => rect.r0 === rect.r1 && rect.c0 === rect.c1;
export const cellCount = (rect: BlockRect) => (rect.r1 - rect.r0 + 1) * (rect.c1 - rect.c0 + 1);
export const holdsCell = (rect: BlockRect, at: CellAt) => at.row >= rect.r0 && at.row <= rect.r1 && at.col >= rect.c0 && at.col <= rect.c1;

/** Which edges of the block a cell is on ("t r b l"), "in" inside it, undefined outside: what the stylesheet draws. */
export function edgesOf(rect: BlockRect | null, row: number, col: number): string | undefined {
  if (!rect || !holdsCell(rect, { row, col })) return undefined;
  return [row === rect.r0 && 't', col === rect.c1 && 'r', row === rect.r1 && 'b', col === rect.c0 && 'l'].filter(Boolean).join(' ') || 'in';
}

/** The corner after Shift and an arrow: one cell on, or with Ctrl or Cmd to the edge of the table. */
export function grownCorner(from: CellAt, arrow: string, toEdge: boolean, size: { rows: number; cols: number }): CellAt {
  const step = (now: number, by: -1 | 1, count: number) => (toEdge ? (by < 0 ? 0 : count - 1) : Math.min(count - 1, Math.max(0, now + by)));
  switch (arrow) {
    case 'ArrowUp':
      return { row: step(from.row, -1, size.rows), col: from.col };
    case 'ArrowDown':
      return { row: step(from.row, 1, size.rows), col: from.col };
    case 'ArrowLeft':
      return { row: from.row, col: step(from.col, -1, size.cols) };
    case 'ArrowRight':
      return { row: from.row, col: step(from.col, 1, size.cols) };
    default:
      return from;
  }
}

const many = (count: number, one: string) => count + ' ' + one + (count === 1 ? '' : 's');

/** What the polite status says of a block: its size, then its first and last cell by activity and column. */
export function spokenBlock(rect: BlockRect, rows: Rows, columns: Columns): string {
  const cell = (row: number, col: number) => (rows[row].titleText || 'Untitled activity') + ' ' + columns[col].label;
  return (
    many(rect.r1 - rect.r0 + 1, 'row') + ' by ' + many(rect.c1 - rect.c0 + 1, 'column') + ' selected, ' + cell(rect.r0, rect.c0) + ' to ' + cell(rect.r1, rect.c1)
  );
}
