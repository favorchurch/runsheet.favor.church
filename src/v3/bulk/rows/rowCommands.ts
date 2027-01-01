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

  /** The rows are out of date: a step waits. The reload asked for after a lost answer may have been lost with it. */
  const waiting = () => {
    if (!ops.outdated?.()) return false;
    ops.refresh();
    return true;
  };

  /** One step that toggles an activity between in (`id`) and out (`held`). */
  const inOut = (state: { id: number; held: ActivitySnapshot | null }) => {
    const putIn = async (): Promise<StepResult> => {
      if (waiting()) return 'later';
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
      if (waiting()) return 'later';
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

  /**
   * A move applies only while every activity it passed still follows it, in the same order. It is one write (issue
   * 467), so nothing can stop it between two places. After a write with no good answer the rows, reloaded, say
   * whether it was stored.
   */
  const moveStep = (itemId: number, direction: MoveDirection, passed: readonly number[]) => {
    // How many of the places the activity stands moved now: undo walks them back, redo walks them again.
    let applied = passed.length;
    let unsure = false;
    /** Whether the rows show it past the first `at` of the activities, with the others still ahead. */
    const stands = (at: number) => {
      const id = history.resolve(itemId);
      const ids = passed.map((other) => history.resolve(other));
      const follows = (others: number[], way: MoveDirection) => others.every((other, i) => ops.neighbour(i ? others[i - 1]! : id, way) === other);
      return follows(ids.slice(at), direction) && follows(ids.slice(0, at).reverse(), opposite(direction));
    };
    const toward = async (target: number): Promise<StepResult> => {
      if (waiting()) return 'later';
      if (!exists(itemId)) return 'gone';
      // `target` is one end of the walk: none of the places (undo), or all of them (redo).
      const forward = target > 0;
      const way = forward ? direction : opposite(direction);
      if (unsure && !stands(applied)) {
        const at = Array.from({ length: passed.length + 1 }, (_, place) => place).find(stands);
        if (at !== undefined) applied = at;
      }
      if (applied !== target) {
        const id = history.resolve(itemId);
        // The activities still to be passed, nearest first.
        const passing = (forward ? passed.slice(applied) : passed.slice(0, applied).reverse()).map((other) => history.resolve(other));
        if (passing.some((other, i) => ops.neighbour(i ? passing[i - 1]! : id, way) !== other)) return 'changed';
        const resent = unsure;
        unsure = true;
        const moved = await ops.moveRow({ itemId: id, direction: way, passing });
        // Rock's order may differ because the unanswered write was stored after the reload: the next one tells.
        if (moved !== true) return moved === 'changed' && !resent ? 'changed' : 'later';
        applied = target;
      }
      unsure = false;
      return true;
    };
    const memo = () => {
      const stood = { applied, unsure };
      return () => void ({ applied, unsure } = stood);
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
