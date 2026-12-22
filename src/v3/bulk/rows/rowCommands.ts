import type { ActivitySnapshot, MoveDirection } from '@/lib/v3/plan/types';
import type { BulkRowOperations } from '@/v3/workspace/types';
import type { StepResult, TableHistory } from '../history';

/**
 * The row changes of Bulk edit as table steps (issue 351 B4, M2, M6, R1). Each runs the workspace's typed row
 * operation and records one step whose undo and redo run those operations again: undo of an insert takes the
 * activity out, its redo brings it back where it was under a new id, and every later step finds it by that id.
 */
export interface RowCommands {
  /** Adds an activity after another (null: first). Its id, or null when none was added. */
  insert(afterItemId: number | null): Promise<number | null>;
  /** Moves an activity this many places up or down, one place a write. Whether it moved at all. */
  move(itemId: number, direction: MoveDirection, places?: number): Promise<boolean>;
  /** Takes an activity out (asked first by the grid). Whether it went. */
  remove(itemId: number): Promise<boolean>;
}

const opposite = (direction: MoveDirection): MoveDirection => (direction === 'up' ? 'down' : 'up');

/**
 * A step on an activity that is gone (ops.hasRow) can no longer be applied, while one whose write did not go through
 * ('later') stays to be tried again. The workspace answers, so a step recorded in an earlier visit to Bulk edit still knows.
 */
export function createRowCommands(ops: BulkRowOperations, history: TableHistory): RowCommands {
  const exists = (id: number) => ops.hasRow(id);
  /** Moves an activity up to `places` places, one write a place, stopping at the first that does not go. How many went. */
  const walk = async (itemId: number, direction: MoveDirection, places: number) => {
    let moved = 0;
    while (moved < places && (await ops.moveRow({ itemId, direction }))) moved += 1;
    return moved;
  };

  /** An activity that is out and comes back (undo of a delete, redo of an insert). */
  const bringBack = async (held: ActivitySnapshot | null): Promise<number | 'gone' | 'later'> => {
    if (!held) return 'gone';
    const id = await ops.restoreRow({ snapshot: held });
    return id === null ? 'later' : id;
  };

  /** An activity that is in and goes (undo of an insert, redo of a delete). */
  const takeOut = async (id: number): Promise<ActivitySnapshot | 'gone' | 'later'> => {
    const at = history.resolve(id);
    if (!exists(at)) return 'gone';
    return (await ops.deleteRow({ itemId: at })) ?? 'later';
  };

  /** One step that toggles an activity between in (`id`) and out (`held`). */
  const inOut = (state: { id: number; held: ActivitySnapshot | null }) => {
    const putIn = async (): Promise<StepResult> => {
      const back = await bringBack(state.held);
      if (back === 'gone' || back === 'later') return back === 'gone' ? false : 'later';
      state.id = back;
      state.held = null;
      return true;
    };
    const putOut = async (): Promise<StepResult> => {
      const taken = await takeOut(state.id);
      if (taken === 'gone' || taken === 'later') return taken === 'gone' ? false : 'later';
      state.held = taken;
      return true;
    };
    return { putIn, putOut };
  };

  return {
    async insert(afterItemId) {
      const id = await ops.insertRow({ afterItemId });
      if (id === null) return null;
      const { putIn, putOut } = inOut({ id, held: null });
      history.seal();
      history.record({ undo: putOut, redo: putIn });
      return id;
    },

    async move(itemId, direction, places = 1) {
      const moved = await walk(itemId, direction, places);
      if (moved === 0) return false;
      // How many of the places the activity stands moved now: undo walks them back, redo walks them again.
      let applied = moved;
      const toward = async (target: number): Promise<StepResult> => {
        const id = history.resolve(itemId);
        if (!exists(id)) return false;
        const way = target > applied ? direction : opposite(direction);
        const went = await walk(id, way, Math.abs(target - applied));
        applied += target > applied ? went : -went;
        return applied === target ? true : 'later';
      };
      history.seal();
      history.record({ undo: () => toward(0), redo: () => toward(moved) });
      return true;
    },

    async remove(itemId) {
      const held = await ops.deleteRow({ itemId });
      if (!held) return false;
      const { putIn, putOut } = inOut({ id: itemId, held });
      history.seal();
      history.record({ undo: putIn, redo: putOut });
      return true;
    },
  };
}
