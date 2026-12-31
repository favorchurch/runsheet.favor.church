import type { ActivitySnapshot, MoveDirection } from '@/lib/v3/plan/types';
import type { BulkRowOperations } from '@/v3/workspace/types';
import { createTableHistory } from '../history';
import { createRowCommands } from '../rows/rowCommands';

/*
 * Issue 351 B4, M2, M6, R1: insert, delete and moves are table steps whose undo and redo run the typed row operations.
 * Undo of an insert removes the row; its redo brings it back where it was under a new id, and the steps after it
 * follow that id.
 */

/** A plan in memory behind the typed operations, as the workspace runs them. `refuse` makes the next calls fail. */
function plan(ids: number[]) {
  let order = [...ids];
  let next = 100;
  /** The next `count` calls fail after `skip` more go through. */
  let refuse = { skip: 0, count: 0 };
  const no = () => {
    if (refuse.skip > 0) {
      refuse.skip -= 1;
      return false;
    }
    if (refuse.count === 0) return false;
    refuse.count -= 1;
    return true;
  };
  const ops: BulkRowOperations = {
    insertRow: jest.fn(async ({ afterItemId }) => {
      if (no()) return null;
      const id = next++;
      order.splice(afterItemId === null ? 0 : order.indexOf(afterItemId) + 1, 0, id);
      return id;
    }),
    moveRow: jest.fn(async ({ itemId, direction }: { itemId: number; direction: MoveDirection }) => {
      const i = order.indexOf(itemId);
      const j = direction === 'up' ? i - 1 : i + 1;
      if (no() || i < 0 || j < 0 || j >= order.length) return false;
      [order[i], order[j]] = [order[j], order[i]];
      return true;
    }),
    deleteRow: jest.fn(async ({ itemId }) => {
      const position = order.indexOf(itemId);
      if (no() || position < 0) return null;
      order = order.filter((id) => id !== itemId);
      return { title: '', durationMinutes: 0, songItemId: null, attributeValues: {}, afterItemId: position > 0 ? order[position - 1] : null, position } as ActivitySnapshot;
    }),
    restoreRow: jest.fn(async ({ snapshot }) => {
      if (no()) return null;
      const id = next++;
      const after = snapshot.afterItemId === null ? -1 : order.indexOf(snapshot.afterItemId);
      order.splice(after >= 0 ? after + 1 : snapshot.position, 0, id);
      return id;
    }),
    refresh: jest.fn(),
    hasRow: (id: number) => order.includes(id),
    neighbour: (id: number, direction: MoveDirection) => {
      const at = order.indexOf(id);
      return at < 0 ? undefined : order[direction === 'up' ? at - 1 : at + 1];
    },
  };
  return {
    ops,
    order: () => order,
    refuseNext: (count = 1, skip = 0) => {
      refuse = { skip, count };
    },
  };
}

function setup(ids = [1, 2, 3, 4, 5]) {
  const p = plan(ids);
  const history = createTableHistory();
  const commands = createRowCommands(p.ops, history);
  return { ...p, history, commands };
}

describe('insert', () => {
  it('adds the row, and undo takes it out with deleteRow', async () => {
    const { commands, history, order, ops } = setup();
    expect(await commands.insert(2)).toBe(100);
    expect(order()).toEqual([1, 2, 100, 3, 4, 5]);
    expect(await history.undo()).toBe('done');
    expect(ops.deleteRow).toHaveBeenLastCalledWith({ itemId: 100 });
    expect(order()).toEqual([1, 2, 3, 4, 5]);
  });

  it('redo brings it back at the same place under a new id, and the next undo finds that id', async () => {
    const { commands, history, order, ops } = setup();
    await commands.insert(null);
    await history.undo();
    expect(await history.redo()).toBe('done');
    expect(ops.restoreRow).toHaveBeenCalledTimes(1);
    expect(order()).toEqual([101, 1, 2, 3, 4, 5]);
    await history.undo();
    expect(ops.deleteRow).toHaveBeenLastCalledWith({ itemId: 101 });
    expect(order()).toEqual([1, 2, 3, 4, 5]);
  });

  it('records nothing when the insert did not go', async () => {
    const { commands, history, refuseNext } = setup();
    refuseNext();
    expect(await commands.insert(1)).toBeNull();
    expect(history.canUndo).toBe(false);
  });

  it('keeps the step to try again when its undo is refused', async () => {
    const { commands, history, order, refuseNext } = setup();
    await commands.insert(5);
    refuseNext();
    expect(await history.undo()).toBe('later');
    expect(order()).toContain(100);
    expect(history.canUndo).toBe(true);
    expect(await history.undo()).toBe('done');
    expect(order()).not.toContain(100);
  });
});

describe('remove', () => {
  it('takes the row out; undo restores it where it was, redo takes the restored row out again', async () => {
    const { commands, history, order, ops } = setup();
    expect(await commands.remove(3)).toBe(true);
    expect(order()).toEqual([1, 2, 4, 5]);
    await history.undo();
    expect(order()).toEqual([1, 2, 100, 4, 5]);
    await history.redo();
    expect(ops.deleteRow).toHaveBeenLastCalledWith({ itemId: 100 });
    expect(order()).toEqual([1, 2, 4, 5]);
  });

  it('follows a row restored by another step: history aliases', async () => {
    const { commands, history, order, ops } = setup();
    await commands.move(3, 'up');
    history.alias(3, 300);
    // The row now goes by 300 in the plan.
    order()[order().indexOf(3)] = 300;
    await history.undo();
    expect(ops.moveRow).toHaveBeenLastCalledWith({ itemId: 300, direction: 'down', passing: [2] });
  });

  it('drops a step whose row is gone', async () => {
    const { commands, history, order } = setup();
    await commands.insert(1);
    order().splice(order().indexOf(100), 1);
    expect(await history.undo()).toBe('gone');
  });
});

describe('move', () => {
  it('moves one place a write, and undo and redo walk the same places back and again', async () => {
    const { commands, history, order, ops } = setup();
    expect(await commands.move(1, 'down', 3)).toBe(true);
    expect(order()).toEqual([2, 3, 4, 1, 5]);
    expect(ops.moveRow).toHaveBeenCalledTimes(3);
    await history.undo();
    expect(order()).toEqual([1, 2, 3, 4, 5]);
    await history.redo();
    expect(order()).toEqual([2, 3, 4, 1, 5]);
  });

  it('records only the places that went, and nothing when none did', async () => {
    const { commands, history, order } = setup();
    expect(await commands.move(1, 'up')).toBe(false);
    expect(history.canUndo).toBe(false);
    expect(await commands.move(4, 'down', 3)).toBe(true);
    expect(order()).toEqual([1, 2, 3, 5, 4]);
    await history.undo();
    expect(order()).toEqual([1, 2, 3, 4, 5]);
  });

  it('carries on from where a refused undo stopped', async () => {
    const { commands, history, order, refuseNext } = setup();
    await commands.move(5, 'up', 2);
    expect(order()).toEqual([1, 2, 5, 3, 4]);
    // The first place goes back, the second is refused: the step stays, one place from home.
    refuseNext(1, 1);
    expect(await history.undo()).toBe('later');
    expect(order()).toEqual([1, 2, 3, 5, 4]);
    expect(await history.undo()).toBe('done');
    expect(order()).toEqual([1, 2, 3, 4, 5]);
    expect(await history.redo()).toBe('done');
    expect(order()).toEqual([1, 2, 5, 3, 4]);
  });
});

describe('a move of several places', () => {
  /** Someone else swaps two activities on the screen. */
  const swap = (order: number[], a: number, b: number) => {
    const [i, j] = [order.indexOf(a), order.indexOf(b)];
    [order[i], order[j]] = [order[j]!, order[i]!];
  };

  it.each(['undo', 'redo'] as const)('moves no row when two of the activities to pass have changed places before %s', async (way) => {
    const { commands, history, order, ops } = setup();
    await commands.move(1, 'down', 3);
    if (way === 'redo') await history.undo();
    // Not the nearest one, which still reads as it did.
    swap(order(), ...((way === 'undo' ? [2, 3] : [3, 4]) as [number, number]));
    const before = [...order()];
    const moves = (ops.moveRow as jest.Mock).mock.calls.length;

    expect((await history.step(way)).skipped).toEqual([{ about: { id: 1 }, reason: 'changed' }]);
    expect(order()).toEqual(before);
    expect(ops.moveRow).toHaveBeenCalledTimes(moves);
    expect(way === 'undo' ? history.canUndo : history.canRedo).toBe(false);
  });

  it('sends the activities still to be passed, nearest first, under the ids they have now', async () => {
    const { commands, history, order, ops } = setup();
    await commands.move(1, 'down', 3);
    expect((ops.moveRow as jest.Mock).mock.calls.every(([input]) => !('passing' in input))).toBe(true);
    history.alias(3, 300);
    order()[order().indexOf(3)] = 300;

    (ops.moveRow as jest.Mock).mockClear();
    await history.undo();
    expect((ops.moveRow as jest.Mock).mock.calls.map(([input]) => input.passing)).toEqual([[4, 300, 2], [300, 2], [2]]);
    (ops.moveRow as jest.Mock).mockClear();
    await history.redo();
    expect((ops.moveRow as jest.Mock).mock.calls.map(([input]) => input.passing)).toEqual([[2, 300, 4], [300, 4], [4]]);
  });

  it('stops between two writes when an activity further on has changed places since the first', async () => {
    const { commands, history, order, ops } = setup();
    // Four places, so two activities stay to be passed after the first write, one beyond the other.
    await commands.move(1, 'down', 4);
    const move = ops.moveRow as jest.Mock;
    const real = move.getMockImplementation()!;
    move.mockClear();
    move.mockImplementationOnce(async (input: Parameters<BulkRowOperations['moveRow']>[0]) => {
      const moved = await real(input);
      // Not the next one to pass: the one after it.
      swap(order(), 2, 3);
      return moved;
    });

    expect((await history.step('undo')).skipped).toEqual([{ about: { id: 1 }, reason: 'changed' }]);
    expect(move).toHaveBeenCalledTimes(1);
    expect(history.canUndo).toBe(false);
  });

  it('keeps every step, move or not, while the rows are out of date', async () => {
    const { commands, history, order, ops } = setup();
    await commands.insert(1);
    await commands.move(5, 'up');
    const before = [...order()];
    let outdated = true;
    ops.outdated = () => outdated;

    expect(await history.step('undo')).toEqual({ outcome: 'later', skipped: [] });
    expect(order()).toEqual(before);
    outdated = false;
    expect(await history.undo()).toBe('done');
    outdated = true;
    // The insert's own step waits too.
    expect(await history.undo()).toBe('later');
    expect(order()).toContain(100);
  });

  it('keeps a deleted activity deleted while the rows are out of date', async () => {
    const { commands, history, order, ops } = setup();
    await commands.remove(3);
    ops.outdated = () => true;

    expect(await history.undo()).toBe('later');
    expect(ops.restoreRow).not.toHaveBeenCalled();
    expect(order()).toEqual([1, 2, 4, 5]);
    expect(history.canUndo).toBe(true);
  });

  it('drops the step when Rock answers that the order changed', async () => {
    const { commands, history, order, ops } = setup();
    await commands.move(1, 'down', 3);
    (ops.moveRow as jest.Mock).mockResolvedValueOnce('changed' as never);
    expect((await history.step('undo')).skipped).toEqual([{ about: { id: 1 }, reason: 'changed' }]);
    expect(order()).toEqual([2, 3, 4, 1, 5]);
    expect(history.canUndo).toBe(false);
  });
});

describe('a move changed since', () => {
  it('is not taken back, or made again, over someone else\'s order', async () => {
    const { commands, history, order, ops } = setup();
    await commands.move(3, 'up');
    await ops.moveRow({ itemId: 3, direction: 'up' });
    expect((await history.step('undo')).skipped).toEqual([{ about: { id: 3 }, reason: 'changed' }]);
    expect(order()).toEqual([3, 1, 2, 4, 5]);

    await commands.move(4, 'up');
    await history.undo();
    await ops.moveRow({ itemId: 4, direction: 'down' });
    const moves = (ops.moveRow as jest.Mock).mock.calls.length;
    expect((await history.step('redo')).skipped).toEqual([{ about: { id: 4 }, reason: 'changed' }]);
    expect(ops.moveRow).toHaveBeenCalledTimes(moves);
  });
});
