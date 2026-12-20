import { createTableHistory, HISTORY_LIMIT, type HistoryStep } from '../tableHistory';

const step = (log: string[], name: string): HistoryStep => ({ undo: () => (log.push('undo ' + name), true), redo: () => (log.push('redo ' + name), true) });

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
      undo: () => {
        history.change('cell', 'x', 'y', () => true);
        history.record({ undo: () => true, redo: () => true });
        recordedWhileApplying = history.size > 0;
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
    history.record({ undo: () => false, redo: () => true });
    history.record({ undo: () => (ready ? true : 'later'), redo: () => true });
    // The step that must wait is still the next to be undone.
    expect(await history.undo()).toBe(false);
    expect(history.size).toBe(2);
    ready = true;
    expect(await history.undo()).toBe(true);
    // The one that can no longer be applied is dropped.
    expect(await history.undo()).toBe(false);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
  });

  it('applies the steps asked for one after the other, in order, even when a key is pressed again at once', async () => {
    const history = createTableHistory();
    const order: string[] = [];
    history.record({ undo: () => (order.push('first'), true), redo: () => true });
    history.record({
      undo: async () => {
        order.push('start');
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push('end');
        return true;
      },
      redo: () => true,
    });
    const [one, two, three] = [history.undo(), history.undo(), history.undo()];
    expect(await one).toBe(true);
    expect(await two).toBe(true);
    expect(await three).toBe(false);
    expect(order).toEqual(['start', 'end', 'first']);
  });

  describe('change', () => {
    it('makes the changes of one value, one after the other, one step from the first before to the last after', async () => {
      const applied: string[] = [];
      const history = createTableHistory();
      const apply = (value: string) => (applied.push(value), true);
      history.change('1:DETAIL', 'a', 'ab', apply);
      history.change('1:DETAIL', 'ab', 'abc', apply);
      history.change('1:DETAIL', 'abc', 'abcd', apply);
      expect(history.size).toBe(1);
      await history.undo();
      await history.redo();
      expect(applied).toEqual(['a', 'abcd']);
    });

    it('starts a new step once sealed, or for another value', () => {
      const history = createTableHistory();
      const apply = () => true;
      history.change('1:DETAIL', 'a', 'ab', apply);
      history.seal();
      history.change('1:DETAIL', 'ab', 'abc', apply);
      history.change('2:DETAIL', '', 'x', apply);
      expect(history.size).toBe(3);
    });

    it('leaves no step when the value is changed back to where it began, or not changed', () => {
      const history = createTableHistory();
      const apply = () => true;
      history.change('1:DURATION', '5', '5', apply);
      expect(history.size).toBe(0);
      history.change('1:DURATION', '5', '6', apply);
      history.change('1:DURATION', '6', '5', apply);
      expect(history.size).toBe(0);
      expect(history.canRedo).toBe(false);
    });

    it('takes a comparison for values that read alike, so tidying is no change', () => {
      const history = createTableHistory();
      const apply = () => true;
      const alike = (a: string, b: string) => a.trim() === b.trim();
      history.change('1:DETAIL', 'text', 'text ', apply, alike);
      expect(history.size).toBe(0);
      history.change('1:DETAIL', 'text', 'more', apply, alike);
      history.change('1:DETAIL', 'text', ' text', apply, alike);
      expect(history.size).toBe(0);
    });

    it('clears the redo steps when a value changes', async () => {
      const history = createTableHistory();
      const apply = () => true;
      history.record({ undo: () => true, redo: () => true });
      await history.undo();
      history.change('1:DETAIL', 'a', 'b', apply);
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

  it('writes a cell through the grid that is showing, and waits when none is', async () => {
    const history = createTableHistory();
    const written: Array<[number, string, string]> = [];
    history.alias(4, 9);
    history.change('4:DETAIL', 'a', 'b', (value) => history.writeCell(4, 'DETAIL', value));
    expect(await history.undo()).toBe(false);
    expect(history.canUndo).toBe(true);
    history.setCellWriter((id, key, value) => (written.push([id, key, value]), true));
    expect(await history.undo()).toBe(true);
    expect(await history.redo()).toBe(true);
    expect(written).toEqual([
      [9, 'DETAIL', 'a'],
      [9, 'DETAIL', 'b'],
    ]);
  });

  it('tells a subscriber on every change', async () => {
    const history = createTableHistory();
    const seen: number[] = [];
    const off = history.subscribe(() => seen.push(history.snapshot()));
    history.record({ undo: () => true, redo: () => true });
    await history.undo();
    off();
    history.record({ undo: () => true, redo: () => true });
    expect(seen).toEqual([1, 2]);
  });
});
