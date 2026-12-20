import { createTableHistory, HISTORY_LIMIT, type HistoryStep } from '../tableHistory';

const step = (log: string[], name: string): HistoryStep => ({ label: name, undo: () => (log.push('undo ' + name), true), redo: () => (log.push('redo ' + name), true) });

describe('TableHistory', () => {
  it('undoes the latest step first and redoes it again (B4)', async () => {
    const log: string[] = [];
    const history = createTableHistory();
    history.record(step(log, 'a'));
    history.record(step(log, 'b'));
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
    expect(await history.undo()).toBe(true);
    expect(await history.undo()).toBe(true);
    expect(await history.undo()).toBe(false);
    expect(history.canRedo).toBe(true);
    await history.redo();
    expect(log).toEqual(['undo b', 'undo a', 'redo a']);
    expect(history.nextLabel('undo')).toBe('a');
    expect(history.nextLabel('redo')).toBe('b');
  });

  it('keeps only the last 50 steps (B4, G2)', async () => {
    const log: string[] = [];
    const history = createTableHistory();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) history.record(step(log, String(i)));
    expect(history.size).toBe(50);
    let undone = 0;
    while (await history.undo()) undone += 1;
    expect(undone).toBe(50);
    // The oldest five fell off: the first one undone is the newest, the last is step 5.
    expect(log[0]).toBe('undo 54');
    expect(log[log.length - 1]).toBe('undo 5');
  });

  it('forgets what could have been redone when a new step is recorded', async () => {
    const log: string[] = [];
    const history = createTableHistory();
    history.record(step(log, 'a'));
    await history.undo();
    expect(history.canRedo).toBe(true);
    history.record(step(log, 'b'));
    expect(history.canRedo).toBe(false);
  });

  it('records nothing while a step is being applied, so an undo is not itself a change', async () => {
    const history = createTableHistory();
    let recordedWhileApplying = false;
    history.record({
      label: 'a',
      undo: () => {
        history.change('cell', 'x', 'y', () => true, 'edit');
        history.record({ label: 'nested', undo: () => true, redo: () => true });
        recordedWhileApplying = history.size > 0 && history.nextLabel('undo') !== null;
        return true;
      },
      redo: () => true,
    });
    await history.undo();
    expect(recordedWhileApplying).toBe(false);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
  });

  it('drops a step that can no longer be applied and keeps one that must wait', async () => {
    const history = createTableHistory();
    let ready = false;
    history.record({ label: 'gone', undo: () => false, redo: () => true });
    history.record({ label: 'wait', undo: () => (ready ? true : 'later'), redo: () => true });
    expect(await history.undo()).toBe(false);
    expect(history.nextLabel('undo')).toBe('wait');
    ready = true;
    expect(await history.undo()).toBe(true);
    expect(await history.undo()).toBe(false);
    expect(history.canUndo).toBe(false);
    expect(history.nextLabel('redo')).toBe('wait');
  });

  it('applies one step at a time', async () => {
    const history = createTableHistory();
    const order: string[] = [];
    history.record({
      label: 'slow',
      undo: async () => {
        order.push('start');
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push('end');
        return true;
      },
      redo: () => true,
    });
    history.record({ label: 'quick', undo: () => (order.push('quick'), true), redo: () => true });
    const first = history.undo();
    const second = history.undo();
    expect(await second).toBe(false);
    expect(await first).toBe(true);
    expect(order).toEqual(['quick']);
  });

  describe('change', () => {
    it('makes the changes of one value, one after the other, one step from the first before to the last after', async () => {
      const applied: string[] = [];
      const history = createTableHistory();
      const apply = (value: string) => (applied.push(value), true);
      history.change('1:DETAIL', 'a', 'ab', apply, 'edit');
      history.change('1:DETAIL', 'ab', 'abc', apply, 'edit');
      history.change('1:DETAIL', 'abc', 'abcd', apply, 'edit');
      expect(history.size).toBe(1);
      await history.undo();
      await history.redo();
      expect(applied).toEqual(['a', 'abcd']);
    });

    it('starts a new step once sealed, or for another value', () => {
      const history = createTableHistory();
      const apply = () => true;
      history.change('1:DETAIL', 'a', 'ab', apply, 'edit');
      history.seal();
      history.change('1:DETAIL', 'ab', 'abc', apply, 'edit');
      history.change('2:DETAIL', '', 'x', apply, 'edit');
      expect(history.size).toBe(3);
    });

    it('leaves no step when the value is changed back to where it began, or not changed', () => {
      const history = createTableHistory();
      const apply = () => true;
      history.change('1:DURATION', '5', '5', apply, 'edit');
      expect(history.size).toBe(0);
      history.change('1:DURATION', '5', '6', apply, 'edit');
      history.change('1:DURATION', '6', '5', apply, 'edit');
      expect(history.size).toBe(0);
      expect(history.canRedo).toBe(false);
    });

    it('takes a comparison for values that read alike, so tidying is no change', () => {
      const history = createTableHistory();
      const apply = () => true;
      const alike = (a: string, b: string) => a.trim() === b.trim();
      history.change('1:DETAIL', 'text', 'text ', apply, 'edit', alike);
      expect(history.size).toBe(0);
      history.change('1:DETAIL', 'text', 'more', apply, 'edit', alike);
      history.change('1:DETAIL', 'text', ' text', apply, 'edit', alike);
      expect(history.size).toBe(0);
    });

    it('clears the redo steps when a value changes', async () => {
      const history = createTableHistory();
      const apply = () => true;
      history.record({ label: 'a', undo: () => true, redo: () => true });
      await history.undo();
      history.change('1:DETAIL', 'a', 'b', apply, 'edit');
      expect(history.canRedo).toBe(false);
    });
  });

  it('finds a row restored under a new id, through every id it has had', () => {
    const history = createTableHistory();
    history.alias(4, 9);
    history.alias(9, 12);
    expect(history.resolve(4)).toBe(12);
    expect(history.resolve(9)).toBe(12);
    expect(history.resolve(3)).toBe(3);
  });

  it('tells a subscriber on every change', async () => {
    const history = createTableHistory();
    const seen: number[] = [];
    const off = history.subscribe(() => seen.push(history.snapshot()));
    history.record({ label: 'a', undo: () => true, redo: () => true });
    await history.undo();
    off();
    history.record({ label: 'b', undo: () => true, redo: () => true });
    expect(seen).toEqual([1, 2]);
  });
});
