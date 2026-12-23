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
    expect(await history.undo()).toBe('done');
    expect(await history.undo()).toBe('done');
    expect(await history.undo()).toBe('empty');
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
    while ((await history.undo()) === 'done') undone += 1;
    expect(undone).toBe(50);
    // The oldest five fell off: the first one undone is the newest, the last is step 5.
    expect(log[0]).toBe('undo 54');
    expect(log[log.length - 1]).toBe('undo 5');
  });

  it('keeps 50 changes of one cell: of 52 the oldest two cannot be taken back, however fast Undo is pressed (B4, G2)', async () => {
    const history = createTableHistory();
    let cell = '10';
    history.setCellWriter(
      (_id, _key, value) => ((cell = value), true),
      (_id, _key, expected) => cell === expected,
    );
    for (let i = 1; i <= 52; i++) {
      const before = cell;
      cell = String(10 + i);
      history.change('1:DURATION', before, cell, (value, expected) => history.writeCell(1, 'DURATION', value, expected));
      history.seal();
    }
    expect(cell).toBe('62');
    // Asked for all at once: each waits its turn, and the presses past the limit find nothing.
    const outcomes = await Promise.all(Array.from({ length: 60 }, () => history.undo()));
    expect(outcomes.filter((outcome) => outcome === 'done')).toHaveLength(50);
    expect(outcomes.slice(50)).toEqual(Array(10).fill('empty'));
    expect(cell).toBe('12');
    expect(history.canUndo).toBe(false);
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

  it('records a change made while a step is still being applied, and that ends what could be redone', async () => {
    const history = createTableHistory();
    let release: () => void = () => undefined;
    history.record(step([], 'earlier'));
    history.record({
      undo: () => new Promise<boolean>((resolve) => (release = () => resolve(true))),
      redo: () => true,
    });
    const undoing = history.undo();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The person edits another cell while the row is still being taken out.
    history.change('2:DETAIL', 'a', 'b', () => true);
    release();
    expect(await undoing).toBe('done');
    expect(history.size).toBe(2);
    expect(history.canRedo).toBe(false);
    expect(await history.undo()).toBe('done');
    expect(history.canUndo).toBe(true);
  });

  it('does not count the cell writes of an undo as changes of the person', async () => {
    const history = createTableHistory();
    history.setCellWriter(() => true);
    history.change('1:DETAIL', 'a', 'b', (value) => history.writeCell(1, 'DETAIL', value));
    await history.undo();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
  });

  it('drops a step that can no longer be applied and keeps one that must wait', async () => {
    const history = createTableHistory();
    let ready = false;
    history.record({ undo: () => false, redo: () => true });
    history.record({ undo: () => (ready ? true : 'later'), redo: () => true });
    // The step that must wait is still the next to be undone.
    expect(await history.undo()).toBe('later');
    expect(history.size).toBe(2);
    ready = true;
    expect(await history.undo()).toBe('done');
    // The one that can no longer be applied is dropped, and the press says so.
    expect(await history.undo()).toBe('gone');
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
  });

  it('goes on to the step behind one that is gone, in the same press', async () => {
    const log: string[] = [];
    const history = createTableHistory();
    history.record(step(log, 'older'));
    history.record({ undo: () => false, redo: () => true });
    expect(await history.undo()).toBe('done');
    expect(log).toEqual(['undo older']);
    expect(history.size).toBe(0);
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
    expect(await one).toBe('done');
    expect(await two).toBe('done');
    expect(await three).toBe('empty');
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
    expect(await history.undo()).toBe('later');
    expect(history.canUndo).toBe(true);
    history.setCellWriter((id, key, value) => (written.push([id, key, value]), true));
    expect(await history.undo()).toBe('done');
    expect(await history.redo()).toBe('done');
    expect(written).toEqual([
      [9, 'DETAIL', 'a'],
      [9, 'DETAIL', 'b'],
    ]);
  });

  it('drops an undo or redo whose cell was changed since, instead of writing over the newer value (review of #399)', async () => {
    const history = createTableHistory();
    const cells = new Map<string, string>([['1:DETAIL', 'B']]);
    history.setCellWriter(
      (id, key, value) => (cells.set(id + ':' + key, value), true),
      (id, key, expected) => cells.get(id + ':' + key) === expected,
    );
    history.change('1:DETAIL', 'A', 'B', (value, expected) => history.writeCell(1, 'DETAIL', value, expected));
    // Changed to C elsewhere (Timeline, or a co-editor's save the plan reloaded).
    cells.set('1:DETAIL', 'C');
    expect(await history.undo()).toBe('gone');
    expect(cells.get('1:DETAIL')).toBe('C');
    // Unchanged since: undo and redo apply.
    history.change('1:DETAIL', 'C', 'D', (value, expected) => history.writeCell(1, 'DETAIL', value, expected));
    cells.set('1:DETAIL', 'D');
    expect(await history.undo()).toBe('done');
    expect(cells.get('1:DETAIL')).toBe('C');
    cells.set('1:DETAIL', 'E');
    expect(await history.redo()).toBe('gone');
    expect(cells.get('1:DETAIL')).toBe('E');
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

describe('a step put back after its save was refused', () => {
  it('goes under a change made meanwhile when undoing, and is not offered again when redoing', async () => {
    const log: string[] = [];
    const history = createTableHistory();
    let held: ReturnType<typeof history.pending> = null;
    history.record({
      undo: () => ((held = history.pending()), log.push('undo old'), true),
      redo: () => ((held = history.pending()), log.push('redo old'), true),
    });

    await history.undo();
    history.change('2:DETAIL', 'a', 'b', () => (log.push('undo new'), true));
    held!.putBack();
    await history.undo();
    await history.undo();
    expect(log).toEqual(['undo old', 'undo new', 'undo old']);

    await history.redo();
    history.change('3:DETAIL', 'a', 'b', () => true);
    held!.putBack();
    expect(history.canRedo).toBe(false);
    expect(history.size).toBe(1);
  });
});
