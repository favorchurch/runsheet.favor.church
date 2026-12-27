import type { ActivitySnapshot, MoveDirection } from '@/lib/v3/plan/types';
import type { BulkRowOperations } from '@/v3/workspace/types';
import type { HistoryStep, StepResult, TableHistory } from '../history';

/**
 * The row changes of a runsheet as undo steps (issue 351 B4, M2, M6, R1; issue 307), for Bulk edit and Timeline
 * alike. Each records one step whose undo and redo run the workspace's typed row operations: undo of an insert
 * takes the activity out, its redo brings it back where it was under a new id, and every later step finds it by
 * that id.
 */
export interface RowCommands {
  /** Adds an activity after another (null: first). Its id, or null when none was added. */
  insert(afterItemId: number | null): Promise<number | null>;
  /** Moves an activity this many places up or down, one place a write. Whether it moved at all. */
  move(itemId: number, direction: MoveDirection, places?: number): Promise<boolean>;
  /** Takes an activity out (asked first by the grid). Whether it went. */
  remove(itemId: number): Promise<boolean>;
  /** Records an add or a duplicate the workspace already made. */
  added(itemId: number): void;
  /** Records a delete the workspace already made. The step is what the delete's own Undo runs. */
  removed(itemId: number, snapshot: ActivitySnapshot): HistoryStep;
  /** Records a move already made: the activities it passed, in order. */
  moved(itemId: number, direction: MoveDirection, passed: readonly number[]): void;
}

const opposite = (direction: MoveDirection): MoveDirection => (direction === 'up' ? 'down' : 'up');

/**
 * A step on an activity that is gone (ops.hasRow) can no longer be applied, while one whose write did not go through
 * ('later') stays to be tried again. The workspace answers, so a step recorded in an earlier visit to Bulk edit still knows.
 */
export function createRowCommands(ops: BulkRowOperations, history: TableHistory): RowCommands {
  const exists = (id: number) => ops.hasRow(history.resolve(id));

  /** One step that toggles an activity between in (`id`) and out (`held`). */
  const inOut = (state: { id: number; held: ActivitySnapshot | null }) => {
    const putIn = async (): Promise<StepResult> => {
      if (ops.outdated?.()) return 'later';
      if (!state.held) return 'gone';
      // Already back (someone else put it back): bringing it back again would make a second copy.
      if (exists(state.id)) return 'changed';
      const id = await ops.restoreRow({ snapshot: state.held });
      if (id === null) return 'later';
      history.alias(history.resolve(state.id), id);
      state.id = id;
      state.held = null;
      return true;
    };
    const putOut = async (): Promise<StepResult> => {
      if (ops.outdated?.()) return 'later';
      if (!exists(state.id)) return 'gone';
      if (ops.untouched?.(history.resolve(state.id)) === false) return 'changed';
      const taken = await ops.deleteRow({ itemId: history.resolve(state.id) });
      if (!taken) return 'later';
      state.held = taken;
      return true;
    };
    const memo = () => {
      const { id, held } = state;
      return () => Object.assign(state, { id, held });
    };
    return { putIn, putOut, memo };
  };

  /** A move applies only while every activity it passed still follows it, in the same order. */
  const moveStep = (itemId: number, direction: MoveDirection, passed: readonly number[]) => {
    // How many of the places the activity stands moved now: undo walks them back, redo walks them again.
    let applied = passed.length;
    const toward = async (target: number): Promise<StepResult> => {
      if (ops.outdated?.()) return 'later';
      if (!exists(itemId)) return 'gone';
      // `target` is one end of the walk: none of the places (undo), or all of them (redo).
      const forward = target > 0;
      const way = forward ? direction : opposite(direction);
      while (applied !== target) {
        const id = history.resolve(itemId);
        // The activities still to be passed, nearest first.
        const passing = (forward ? passed.slice(applied) : passed.slice(0, applied).reverse()).map((other) => history.resolve(other));
        // All or nothing: each of them reads as it was left before the first write, and again before every later one.
        if (passing.some((other, i) => ops.neighbour(i ? passing[i - 1]! : id, way) !== other)) return 'changed';
        const moved = await ops.moveRow({ itemId: id, direction: way, passing });
        if (moved !== true) return moved || 'later';
        applied += forward ? 1 : -1;
      }
      return true;
    };
    const memo = () => {
      const stood = applied;
      return () => void (applied = stood);
    };
    history.seal();
    history.record({ about: { id: itemId }, undo: () => toward(0), redo: () => toward(passed.length), memo });
  };

  const added = (id: number) => {
    const { putIn, putOut, memo } = inOut({ id, held: null });
    history.seal();
    history.record({ about: { id }, undo: putOut, redo: putIn, memo });
  };

  const removed = (id: number, held: ActivitySnapshot) => {
    const { putIn, putOut, memo } = inOut({ id, held });
    history.seal();
    return history.record({ about: { id }, undo: putIn, redo: putOut, memo });
  };

  return {
    added,
    removed,
    moved: moveStep,

    async insert(afterItemId) {
      const id = await ops.insertRow({ afterItemId });
      if (id === null) return null;
      added(id);
      return id;
    },

    async move(itemId, direction, places = 1) {
      const passed: number[] = [];
      while (passed.length < places) {
        const beside = ops.neighbour(itemId, direction);
        if (beside === undefined || (await ops.moveRow({ itemId, direction })) !== true) break;
        passed.push(beside);
      }
      if (passed.length === 0) return false;
      moveStep(itemId, direction, passed);
      return true;
    },

    async remove(itemId) {
      const held = await ops.deleteRow({ itemId });
      if (!held) return false;
      removed(itemId, held);
      return true;
    },
  };
}
