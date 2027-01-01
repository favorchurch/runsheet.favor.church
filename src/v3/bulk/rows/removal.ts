/**
 * What the Table says before it deletes rows (runsheet 756): the menu's entry, and the question's title and words.
 * The rows given here are the ones the delete would take: none is deleted already.
 */
import type { PlanActivity } from '@/lib/v3/plan/types';
import { rowsUnder } from '@/v3/sections/sheet/model';

/** How many names the question lists before it counts the rest. */
const NAMED = 3;

/** "Delete row" for one activity, "Delete section" for one heading, else the count. */
export function deleteLabel(gone: readonly PlanActivity[]): string {
  if (gone.length === 1) return gone[0].section ? 'Delete section' : 'Delete row';
  return gone.length === 0 ? 'Delete rows' : `Delete ${gone.length} rows`;
}

export function deleteTitle(gone: readonly PlanActivity[]): string {
  if (gone.length === 1) return gone[0].section ? 'Delete this section?' : 'Delete this row?';
  return `Delete ${gone.length} rows?`;
}

/** A row as the grid calls it. */
export const rowTitle = (row: Pick<PlanActivity, 'titleText'>): string => row.titleText || 'Untitled activity';

/** "A", "A and B", "A, B and C", "A, B, C and 2 more". */
export function namedRows(gone: readonly PlanActivity[]): string {
  const names = gone.slice(0, NAMED).map(rowTitle);
  const rest = gone.length - names.length;
  if (rest > 0) return `${names.join(', ')} and ${rest} more`;
  const last = names.pop()!;
  return names.length > 0 ? `${names.join(', ')} and ${last}` : last;
}

/**
 * What the question says of the activities under the headings it deletes: they stay. Only those not deleted with
 * their heading are spoken of, and with none left nothing is said. `live` are the rows not deleted yet.
 */
export function keptUnder(live: readonly PlanActivity[], gone: readonly PlanActivity[]): string {
  const going = new Set(gone.map((row) => row.id));
  const headings = live.flatMap((row, index) => {
    if (!row.section || !going.has(row.id)) return [];
    const under = rowsUnder(live, index);
    return [{ row, under: under.length, kept: under.filter((one) => !going.has(one.id)).length }];
  });
  const keeping = headings.filter((heading) => heading.kept > 0);
  if (keeping.length === 0) return '';
  const kept = keeping.reduce((sum, heading) => sum + heading.kept, 0);
  const other = headings.some((heading) => heading.under > heading.kept) ? 'other ' : '';
  const under = gone.length === 1 ? 'it' : keeping.length === 1 ? rowTitle(keeping[0].row) : 'these sections';
  return kept === 1 ? `The ${other}activity under ${under} stays.` : `The ${other}activities under ${under} stay.`;
}
