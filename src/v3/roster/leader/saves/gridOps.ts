/**
 * Changes laid over a team grid that was already read: the ones still saving, and the ones Rock has
 * since confirmed. Only the cells a change names are rebuilt; every other cell is the same object.
 */
import { isGap } from '@/lib/v3/roster/leader/leaderRules';
import type { PhotoHint } from '../leaderModel';
import type { GridCell, GridOccupant, GridOccurrence, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';

/** What an occupant carries while its change is on the way to Rock. */
export interface Saving {
  /** The queued change. */
  key: number;
  /** Not sent yet, and may still be taken back. */
  undo: boolean;
  /** Being removed from this cell, or moved out of it. It stays listed until Rock answers. */
  leaving?: true;
}

export interface ShownOccupant extends GridOccupant {
  saving?: Saving;
  /** See PhotoHint: set while an add from the picker is on its way. */
  photoPlace?: PhotoHint['photoPlace'];
}

/** One position at one service. */
export interface Slot {
  scheduleId: number;
  locationId: number;
  date: string;
}

export type GridOp =
  | { op: 'put'; at: Slot; occupant: ShownOccupant }
  | { op: 'drop'; attendanceId: number }
  | { op: 'mark'; attendanceId: number; patch: Partial<ShownOccupant> }
  /** One date as Rock holds it, read again. */
  | { op: 'date'; date: string; occurrences: GridOccurrence[] };

/** A team grid cell's own name in the page, so that focus can be sent back to it. */
export const cellId = (groupId: number, { locationId, scheduleId, date }: Slot) => `${groupId}:${locationId}:${scheduleId}:${date}`;

export const savingOf = (occupant: GridOccupant): Saving | undefined => (occupant as ShownOccupant).saving;

export const isLeaving = (occupant: object): boolean => (occupant as ShownOccupant).saving?.leaving === true;

/** Who the cell holds once what is saving lands: for gaps, counts and who can be put in it. */
export const staying = <T extends object>(occupants: readonly T[]): T[] => occupants.filter((o) => !isLeaving(o));

/** The same person listed once: by attendance, or by who they are. */
const sameEntry = (a: GridOccupant, b: GridOccupant) => a.attendanceId === b.attendanceId || (a.personId !== null && a.personId === b.personId);

export function applyToCell(cell: GridCell, slot: Slot, ops: readonly GridOp[]): GridCell {
  let occupants: GridOccupant[] = cell.occupants;
  for (const op of ops) {
    if (op.op === 'drop' && occupants.some((o) => o.attendanceId === op.attendanceId)) {
      occupants = occupants.filter((o) => o.attendanceId !== op.attendanceId);
    } else if (op.op === 'mark' && occupants.some((o) => o.attendanceId === op.attendanceId)) {
      occupants = occupants.map((o) => (o.attendanceId === op.attendanceId ? { ...o, ...op.patch } : o));
    } else if (op.op === 'put' && op.at.locationId === slot.locationId && op.at.scheduleId === slot.scheduleId && op.at.date === slot.date) {
      const at = occupants.findIndex((o) => sameEntry(o, op.occupant));
      const rest = occupants.filter((o) => !sameEntry(o, op.occupant));
      rest.splice(at < 0 ? rest.length : at, 0, op.occupant);
      occupants = rest;
    } else if (op.op === 'date' && op.date === slot.date) {
      // For a cell on its own, as the open sheet holds it. `applyOps` replaces whole occurrences instead.
      const read = op.occurrences
        .find((o) => o.date === op.date && o.scheduleId === slot.scheduleId)
        ?.cells.find((c) => c.locationId === slot.locationId);
      if (read) occupants = read.occupants;
    }
  }
  return occupants === cell.occupants ? cell : { ...cell, occupants, gap: isGap(staying(occupants)) };
}

function applyToOccurrence(occurrence: GridOccurrence, ops: readonly GridOp[]): GridOccurrence {
  const cells = occurrence.cells.map((cell) =>
    applyToCell(cell, { scheduleId: occurrence.scheduleId, locationId: cell.locationId, date: occurrence.date }, ops),
  );
  if (cells.every((cell, i) => cell === occurrence.cells[i])) return occurrence;
  return { ...occurrence, cells, gapCount: cells.filter((c) => c.gap).length };
}

/** The grid with these changes on it, in order. The same grid when none of them touches it. */
export function applyOps(grid: TeamGrid, ops: readonly GridOp[]): TeamGrid {
  let occurrences = grid.occurrences;
  let run: GridOp[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const next = occurrences.map((o) => applyToOccurrence(o, run));
    if (next.some((o, i) => o !== occurrences[i])) occurrences = next;
    run = [];
  };
  for (const op of ops) {
    if (op.op !== 'date') {
      run.push(op);
      continue;
    }
    flush();
    const read = new Map(op.occurrences.filter((o) => o.date === op.date).map((o) => [o.key, o]));
    occurrences = occurrences.map((o) => (o.date === op.date ? (read.get(o.key) ?? o) : o));
  }
  flush();
  return occurrences === grid.occurrences ? grid : { ...grid, occurrences };
}
