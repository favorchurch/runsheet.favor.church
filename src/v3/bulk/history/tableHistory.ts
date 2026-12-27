/** Issue 351 G2: undo reaches the person's own changes in this visit, up to this many steps. */
export const HISTORY_LIMIT = 50;

/**
 * What a step did. `true`: applied. `'changed'` (or `false`): the value or order was changed since, so it is
 * not written over. `'gone'`: its activity is gone. Both drop the step. `'later'`: it cannot be applied right
 * now (a write in flight, a refusal, no connection): the step stays where it was and the person tries again.
 */
export type StepResult = boolean | 'changed' | 'gone' | 'later';

/**
 * How a press of Undo or Redo ended. `done`: a step was applied. `empty`: nothing to take back or put back.
 * `gone`: the steps that were left could not be applied any more and were dropped.
 * `later`: the next step must wait for something, and is still there.
 */
export type HistoryOutcome = 'done' | 'empty' | 'gone' | 'later';

/** What a step is about, for the words said after it: the activity, and the field when it is one field's. */
export interface StepAbout {
  id: number;
  field?: string;
}

export interface HistoryStep {
  undo: () => StepResult | Promise<StepResult>;
  redo: () => StepResult | Promise<StepResult>;
  about?: StepAbout;
  /** For a step that keeps its own place (a row taken out, places moved): notes it, and the answer puts it back. */
  memo?: () => () => void;
}

/** A step that was dropped because it no longer matches. */
export interface SkippedStep {
  about?: StepAbout;
  reason: 'changed' | 'gone';
}

export interface HistoryWalk {
  outcome: HistoryOutcome;
  /** The step that was applied. */
  applied?: StepAbout;
  /** The steps dropped on the way, newest first. */
  skipped: SkippedStep[];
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
  private holder: ((id: number, key: string, expected: string) => StepResult) | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  /** The step Undo or Redo is applying right now. */
  private applying: { entry: Entry; way: 'undo' | 'redo' } | null = null;
  /** Runsheet 542: takes back the saved step last applied into a draft that is not saved. */
  private lent: (() => void) | null = null;

  constructor(private readonly limit: number = HISTORY_LIMIT) {}

  /** Records a step. It clears whatever could have been redone. The answer names the step for `holds` and `undoStep`. */
  record(step: HistoryStep): HistoryStep {
    const entry = { ...step };
    this.push(entry);
    return entry;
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
    about?: StepAbout,
  ): void {
    const top = this.past[this.past.length - 1];
    if (top && this.open === group && top.group === group && top.value) {
      top.value.after = after;
      if (same(top.value.before as T, after)) {
        this.past.pop();
        // The step is gone: typing on starts a new one, and is not merged into the one below it.
        this.open = null;
      }
      this.future = [];
      this.recorded += 1;
      this.changed();
      return;
    }
    if (same(before, after)) return;
    // Undo puts `before` back only over `after`, and redo `after` only over `before`: a value changed since
    // (in Timeline, or by someone else) is not written over (`apply` answers false and the step is dropped).
    const value = { before: before as unknown, after: after as unknown };
    this.push({ group, value, about, undo: () => apply(value.before as T, value.after as T), redo: () => apply(value.after as T, value.before as T) });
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
    return this.step('undo').then((walk) => walk.outcome);
  }

  redo(): Promise<HistoryOutcome> {
    return this.step('redo').then((walk) => walk.outcome);
  }

  /**
   * Undo or Redo, with what was applied and what was skipped. With `lend` the step went into a draft, which stores
   * nothing: `giveBack` returns it, and `keepLent` leaves it applied.
   */
  step(way: 'undo' | 'redo', lend = false): Promise<HistoryWalk> {
    return this.queue(() => this.walk(way, lend));
  }

  /** The draft a step went into is empty again and nothing was saved: the step stands as before. */
  giveBack(): void {
    const back = this.lent;
    this.lent = null;
    back?.();
  }

  /** A Save stored the draft, what was lent with it. */
  keepLent(): void {
    this.lent = null;
  }

  /** Whether this step can still be undone. */
  holds(step: HistoryStep): boolean {
    return this.past.includes(step as Entry);
  }

  /**
   * Undoes one step wherever it stands (a delete's own toast). Taken back as the newest step it can be redone;
   * from further down it leaves the history. Null when it is no longer there.
   */
  undoStep(step: HistoryStep): Promise<HistoryWalk | null> {
    return this.queue(async () => {
      const entry = step as Entry;
      if (!this.past.includes(entry)) return null;
      this.open = null;
      const newest = this.past[this.past.length - 1] === entry;
      const marker = this.recorded;
      const result = await this.apply(entry, 'undo');
      if (result === 'later') return { outcome: 'later', skipped: [] } as HistoryWalk;
      const at = this.past.indexOf(entry);
      if (at >= 0) this.past.splice(at, 1);
      if (result === true && newest && marker === this.recorded) this.future.push(entry);
      this.changed();
      return result === true
        ? { outcome: 'done', applied: entry.about, skipped: [] }
        : { outcome: 'gone', skipped: [{ about: entry.about, reason: reasonOf(result) }] };
    });
  }

  /**
   * Asked by a writer while a step is applied, for a write Rock may still refuse: `putBack` then returns that
   * step to where it was, so it is not lost or counted as done, and `drop` takes out one that no longer
   * matches. Null outside a press of Undo or Redo.
   */
  pending(): { way: 'undo' | 'redo'; putBack: () => void; drop: () => void } | null {
    const current = this.applying;
    if (!current) return null;
    const { entry, way } = current;
    // Where the step stood, to put it back under any change recorded while its save was out.
    const stood = this.past.length;
    const marker = this.recorded;
    return {
      way,
      putBack: () => {
        const [from, to] = way === 'undo' ? [this.future, this.past] : [this.past, this.future];
        const at = from.lastIndexOf(entry);
        if (at >= 0) from.splice(at, 1);
        const changedSince = this.recorded !== marker;
        // A change made since has ended what could be redone, and is newer than a step that was being undone.
        if (!to.includes(entry) && !(way === 'redo' && changedSince)) to.splice(changedSince ? stood : to.length, 0, entry);
        this.open = null;
        this.changed();
      },
      drop: () => {
        for (const list of [this.past, this.future]) {
          const at = list.lastIndexOf(entry);
          if (at >= 0) list.splice(at, 1);
        }
        this.open = null;
        this.changed();
      },
    };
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
   * The workspace says how a cell takes a value, for the whole visit, so a step made in Bulk edit is applied in
   * Timeline and the other way round; with no writer the step waits.
   */
  setCellWriter(
    writer: ((id: number, key: string, value: string) => boolean) | null,
    holds: ((id: number, key: string, expected: string) => StepResult) | null = null,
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
    return this.writer(this.resolve(id), key, value) || 'gone';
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

  private queue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.tail.then(run);
    this.tail = next.catch(() => undefined);
    return next;
  }

  private async apply(entry: Entry, way: 'undo' | 'redo'): Promise<StepResult> {
    try {
      return await entry[way]();
    } catch {
      // Unknown how far it got: the step is kept, and its own checks decide when it is tried again.
      return 'later';
    }
  }

  /** Applies the next step; one that can no longer be applied is dropped and the one behind it is tried. */
  private async walk(way: 'undo' | 'redo', lend = false): Promise<HistoryWalk> {
    const skipped: SkippedStep[] = [];
    this.open = null;
    for (;;) {
      const from = way === 'undo' ? this.past : this.future;
      const entry = from[from.length - 1];
      if (!entry) return { outcome: skipped.length ? 'gone' : 'empty', skipped };
      // Taken out while it is applied, so a change recorded meanwhile cannot be mistaken for it.
      from.pop();
      const marker = this.recorded;
      const place = lend ? entry.memo?.() : undefined;
      const aliases = lend ? new Map(this.aliases) : null;
      // Set only while the step starts: a writer is called before its first pause.
      this.applying = { entry, way };
      const applied = this.apply(entry, way);
      this.applying = null;
      const result = await applied;
      if (result === 'later') {
        (way === 'undo' ? this.past : this.future).push(entry);
        this.changed();
        return { outcome: 'later', skipped };
      }
      if (result === true) {
        if (aliases) {
          this.lent = () => {
            const [applied, stood] = way === 'undo' ? [this.future, this.past] : [this.past, this.future];
            const at = applied.lastIndexOf(entry);
            if (at < 0) return;
            applied.splice(at, 1);
            stood.push(entry);
            place?.();
            this.aliases = aliases;
            this.changed();
          };
        }
        // A change made while the step was being applied ended what could be redone: this step is not one of those.
        if (way === 'redo' || marker === this.recorded) {
          const to = way === 'undo' ? this.future : this.past;
          to.push(entry);
          if (to.length > this.limit) to.shift();
        }
        this.changed();
        return { outcome: 'done', applied: entry.about, skipped };
      }
      skipped.push({ about: entry.about, reason: reasonOf(result) });
      this.changed();
    }
  }
}

const reasonOf = (result: StepResult): SkippedStep['reason'] => (result === 'gone' ? 'gone' : 'changed');

export const createTableHistory = (limit?: number): TableHistory => new TableHistory(limit);
