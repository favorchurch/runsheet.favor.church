import { extractCellUrl, htmlToPlainText, legacyValueToHtml } from '@/lib/richText';
import { durationToStored } from '@/lib/v3/plan/duration';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { CellAt } from '../cells';
import type { TableColumn } from '../layout';
import type { BlockRect } from './model';

/** One value for one field of one activity, as the draft's `setCells` takes it. */
export type CellWrite = readonly [itemId: number, field: string, value: string];

/** A text cell that holds words: what a format acts on. */
export interface TextCell {
  id: number;
  key: string;
  value: string;
}

export interface BlockSource {
  rows: readonly PlanActivity[];
  table: readonly TableColumn[];
  valueOf: (activity: PlanActivity, key: string) => string;
  /** A deleted row, and a cell of a heading that takes no typing: a block action leaves them alone. */
  leftAlone: (at: CellAt) => boolean;
}

/** The cells of a block that take a change, row by row. */
function changeable(rect: BlockRect, { rows, table, leftAlone }: BlockSource) {
  const out: Array<{ activity: PlanActivity; column: TableColumn }> = [];
  for (let row = rect.r0; row <= rect.r1; row += 1) {
    for (let col = rect.c0; col <= rect.c1; col += 1) if (!leftAlone({ row, col })) out.push({ activity: rows[row], column: table[col] });
  }
  return out;
}

/** What empties a cell. An Activity cell and its song have nothing here: a name is never cleared (issue 671 C). */
function emptied(column: TableColumn, activity: PlanActivity): Array<readonly [string, string]> {
  switch (column.kind) {
    case 'rich':
      return [[column.key, '']];
    case 'people':
      return activity.people.map((cell) => [cell.key, ''] as const);
    case 'minutes':
      // No length is 0 minutes: an empty box is no duration, and Save would refuse it.
      return [[column.key, durationToStored(0)]];
    default:
      return [];
  }
}

/** Clear and cut of a block: the values that change, and how many activity names the block holds and keeps. */
export function clearBlock(rect: BlockRect, source: BlockSource): { writes: CellWrite[]; names: number } {
  const cells = changeable(rect, source);
  return {
    writes: cells.flatMap(({ activity, column }) =>
      emptied(column, activity)
        .filter(([key, value]) => source.valueOf(activity, key) !== value)
        .map(([key, value]): CellWrite => [activity.id, key, value]),
    ),
    names: cells.filter(({ activity, column }) => column.kind === 'title' && !activity.section).length,
  };
}

/** The note for names a clear or cut kept. */
export const namesStay = (names: number) => (names === 1 ? 'The activity name stays.' : 'Activity names stay.');

/** The text cells of a block that have words in them: a format makes no change in an empty one. */
export function textCells(rect: BlockRect, source: BlockSource): TextCell[] {
  return changeable(rect, source).flatMap(({ activity, column }) => {
    if (column.kind !== 'rich') return [];
    const value = source.valueOf(activity, column.key);
    return htmlToPlainText(legacyValueToHtml(extractCellUrl(value).contentHtml)).trim() ? [{ id: activity.id, key: column.key, value }] : [];
  });
}
