/** Issue 351 G2: undo reaches the person's own changes in this visit, up to this many steps. */
export const HISTORY_LIMIT = 50;

/**
 * What a step did to the table. `true`: applied. `false`: it can no longer be applied (the row is gone),
 * so the step is dropped. `'later'`: something else is in the way for now (a write still in flight): the
 * step stays where it was and the person tries again.
 */
export type StepResult = boolean | 'later';

/**
 * How a press of Undo or Redo ended. `done`: a step was applied. `empty`: nothing to take back or put back.
 * `gone`: the steps that were left could not be applied any more (their rows are gone) and were dropped.
 * `later`: the next step must wait for something, and is still there.
 */
export type HistoryOutcome = 'done' | 'empty' | 'gone' | 'later';

export interface HistoryStep {
  undo: () => StepResult | Promise<StepResult>;
  redo: () => StepResult | Promise<StepResult>;
}

interface Entry extends HistoryStep {
  /** Edits of one value made in a row share a group until it is sealed: one step, not one per keystroke. */
  group?: string;
  value?: { before: unknown; after: unknown };
}

/**
 * The undo and redo steps of one visit to a table (B3, B4). Cells, durations and row changes record a step each;
 * the bar's Undo and Redo and the keyboard shortcuts walk them, one after the other in the order they were asked
 * for. A change made while a step is still being applied is recorded as it is made, and ends what could be redone.
 */
export class TableHistory {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private open: string | null = null;
  private version = 0;
  /** Counts the changes recorded, so a step that was being applied can tell one was made meanwhile. */
  private recorded = 0;
  private listeners = new Set<() => void>();
  private aliases = new Map<number, number>();
  private writer: ((id: number, key: string, value: string) => boolean) | null = null;
  private holder: ((id: number, key: string, expected: string) => boolean) | null = null;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly limit: number = HISTORY_LIMIT) {}

  /** Records a step. It clears whatever could have been redone. */
  record(step: HistoryStep): void {
    this.push({ ...step });
  }

  /**
   * Records a change of one value. Changes to the same `group` that follow each other, with no `seal` between,
   * are one step that goes from the first `before` to the latest `after`; a change back to where it began leaves no step.
   * `same` says when two values are the same one (text the editor reads alike).
   */
  change<T>(
    group: string,
    before: T,
    after: T,
    apply: (value: T, expected: T) => StepResult | Promise<StepResult>,
    same: (a: T, b: T) => boolean = Object.is,
  ): void {
    const top = this.past[this.past.length - 1];
    if (top && this.open === group && top.group === group && top.value) {
      top.value.after = after;
      if (same(top.value.before as T, after)) this.past.pop();
      this.future = [];
      this.recorded += 1;
      this.changed();
      return;
    }
    if (same(before, after)) return;
    // Undo puts `before` back only over `after`, and redo `after` only over `before`: a value changed since
    // (in Timeline, or by someone else) is not written over (`apply` answers false and the step is dropped).
    const value = { before: before as unknown, after: after as unknown };
    this.push({ group, value, undo: () => apply(value.before as T, value.after as T), redo: () => apply(value.after as T, value.before as T) });
    this.open = group;
  }

  /** Ends the step being added to: what is changed next is a step of its own. */
  seal(): void {
    this.open = null;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get size(): number {
    return this.past.length;
  }

  undo(): Promise<HistoryOutcome> {
    return this.queue(() => this.walk('undo'));
  }

  redo(): Promise<HistoryOutcome> {
    return this.queue(() => this.walk('redo'));
  }

  /** A row restored under a new id: steps made against the old one find it by the new one. */
  alias(from: number, to: number): void {
    if (from !== to) this.aliases.set(from, to);
  }

  resolve(id: number): number {
    let at = id;
    for (let hops = 0; this.aliases.has(at) && hops < this.limit * 2; hops++) at = this.aliases.get(at)!;
    return at;
  }

  /**
   * The grid that is showing the table says how a cell takes a value. Steps write cells through it, so a step made in
   * an earlier visit to Bulk edit still finds the grid there is now; with none showing the step waits.
   */
  setCellWriter(
    writer: ((id: number, key: string, value: string) => boolean) | null,
    holds: ((id: number, key: string, expected: string) => boolean) | null = null,
  ): void {
    this.writer = writer;
    this.holder = writer ? holds : null;
  }

  /** Whether a cell still holds the value a step left in it: false when it was changed since (the step is stale). */
  cellHolds(id: number, key: string, expected: string): StepResult {
    if (!this.writer) return 'later';
    return this.holder ? this.holder(this.resolve(id), key, expected) : true;
  }

  /** Writes a cell. With `expected`, only when the cell still holds it: a cell changed since is not written over. */
  writeCell(id: number, key: string, value: string, expected?: string): StepResult {
    if (!this.writer) return 'later';
    if (expected !== undefined) {
      const holds = this.cellHolds(id, key, expected);
      if (holds !== true) return holds;
    }
    return this.writer(this.resolve(id), key, value);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Changes on every record, undo and redo: what a component reads to know it must look again. */
  snapshot = (): number => this.version;

  private push(entry: Entry) {
    this.past.push(entry);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.open = null;
    this.recorded += 1;
    this.changed();
  }

  private changed() {
    this.version += 1;
    this.listeners.forEach((listener) => listener());
  }

  private queue(run: () => Promise<HistoryOutcome>): Promise<HistoryOutcome> {
    const next = this.tail.then(run);
    this.tail = next.catch(() => undefined);
    return next;
  }

  /** Applies the next step; one that can no longer be applied is dropped and the one behind it is tried. */
  private async walk(way: 'undo' | 'redo'): Promise<HistoryOutcome> {
    let dropped = false;
    this.open = null;
    for (;;) {
      const from = way === 'undo' ? this.past : this.future;
      const entry = from.pop();
      if (!entry) return dropped ? 'gone' : 'empty';
      const marker = this.recorded;
      let result: StepResult = false;
      try {
        result = await entry[way]();
      } catch {
        result = false;
      }
      if (result === 'later') {
        (way === 'undo' ? this.past : this.future).push(entry);
        this.changed();
        return 'later';
      }
      if (result === true) {
        // A change made while the step was being applied ended what could be redone: this step is not one of those.
        if (way === 'redo' || marker === this.recorded) {
          const to = way === 'undo' ? this.future : this.past;
          to.push(entry);
          if (to.length > this.limit) to.shift();
        }
        this.changed();
        return 'done';
      }
      dropped = true;
      this.changed();
    }
  }
}

export const createTableHistory = (limit?: number): TableHistory => new TableHistory(limit);
