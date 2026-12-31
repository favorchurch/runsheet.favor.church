import type { PreviewPutBackResult, PutBackPreview, ReadOpenResetResult, ResetFacts } from '@/lib/v3/reset/types';
import type { ResetClient } from './client';
import { runSteps, type RunEnd, type Wait } from './run';
import { isUntouched } from './words';

export interface SheetNote {
  tone: 'warn' | 'bad';
  lead: string;
  rest?: string;
}

type OpenReset = Extract<ReadOpenResetResult, { status: 'open' }>;

/** A reset or put back that stands part way. */
export interface StoppedReset extends Pick<OpenReset, 'revision' | 'kind' | 'template' | 'putBack'> {
  /** How many activities Put it back returns; null until that is read. */
  count: number | null;
  /** Why it stopped, when it was not Rock. */
  error?: string;
}

export type ResetSheetState =
  /** `facts` null: being read, or `note` says they could not be. `off`: it cannot be started as things are. */
  | { kind: 'ask'; facts: ResetFacts | null; note: SheetNote | null; off: boolean; busy: boolean }
  | { kind: 'stopped'; at: StoppedReset; busy: boolean }
  /** `from`: the stopped reset the person came from, which Cancel goes back to. */
  | { kind: 'back'; revision: number; preview: PutBackPreview | null; note: SheetNote | null; busy: boolean; from: StoppedReset | null }
  | { kind: 'differs'; activities: string[] };

export interface ResetSnapshot {
  sheet: ResetSheetState | null;
  toast: { message: string; undo?: number } | null;
  /** A reset or put back of this page is on its way: nothing else is saved meanwhile. */
  running: boolean;
  /** Whether there is a default template to go back to; null until that is known. */
  offered: boolean | null;
  /** Counts the times this page changed the activities as a whole: what named the old ones is forgotten. */
  epoch: number;
}

/** How a put back asked for from version history ended. */
export type PutBackEnd = RunEnd | { how: 'changed'; preview: PutBackPreview };

export interface ResetControllerOptions {
  channelId: number;
  client: ResetClient;
  wait?: Wait;
}

/** Between two looks at an open reset: one that got no further in this time has no page stepping it. */
const LOOK_MS = 2000;
/** While a stopped reset is on screen, to see that someone else took it up. */
const WATCH_MS = 10_000;
/** While someone else is editing, to see that they are done. */
const EDITING_MS = 5000;
const LOOK_TRIES = 3;

const NOTHING = 'Nothing was changed. Try again.';
const NOT_RESET: SheetNote = { tone: 'bad', lead: 'Could not reset.', rest: NOTHING };
const NOT_PUT_BACK: SheetNote = { tone: 'bad', lead: 'Could not put it back.', rest: NOTHING };
const NOT_READ: SheetNote = { tone: 'bad', lead: 'Could not read this runsheet.', rest: 'Nothing was changed.' };
const NO_TEMPLATE: SheetNote = { tone: 'warn', lead: 'There is no default template for this runsheet.' };
const busyNote = (by: string | null): SheetNote => ({ tone: 'warn', lead: `${by ?? 'Someone else'} is resetting this runsheet.`, rest: 'Wait until it is done.' });

const sleep: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`;
const orNull = <T>(work: Promise<T>): Promise<T | null> => work.catch(() => null);
const warnOnLeave = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  event.returnValue = '';
};

/**
 * Reset to template on one open runsheet (issue 309): the confirm sheet, the steps, the stopped state with its two
 * ways on, and every put back (Undo in the message, Put it back, Restore in version history).
 */
export function createResetController({ channelId, client, wait = sleep }: ResetControllerOptions) {
  let state: ResetSnapshot = { sheet: null, toast: null, running: false, offered: null, epoch: 0 };
  const listeners = new Set<() => void>();
  const set = (next: Partial<ResetSnapshot>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  let active = true;
  /** Waits for the page's own saves, then keeps new ones back until the answer is called. Null: they did not end. */
  let holdPage: () => Promise<(() => void) | null> = async () => () => undefined;
  let onChanged = () => undefined as void;
  /** Counts the sheets opened, so an answer for an earlier one is dropped. */
  let turn = 0;
  let requestKey = newKey();
  let looking = false;
  /** Unsaved changes are on screen: a stopped reset found meanwhile waits. */
  let quiet = false;
  let found: OpenReset | null = null;
  /** A stopped reset the person closed is not opened over them again. */
  let closed: number | null = null;

  const open = (sheet: ResetSheetState) => {
    turn += 1;
    set({ sheet, toast: null });
    return turn;
  };
  const patchAsk = (next: Partial<Extract<ResetSheetState, { kind: 'ask' }>>) => {
    if (state.sheet?.kind === 'ask') set({ sheet: { ...state.sheet, ...next } });
  };
  const patchBack = (next: Partial<Extract<ResetSheetState, { kind: 'back' }>>) => {
    if (state.sheet?.kind === 'back') set({ sheet: { ...state.sheet, ...next } });
  };
  const changed = () => {
    // What was found before this is no longer so.
    found = null;
    set({ epoch: state.epoch + 1 });
    onChanged();
  };

  /** Runs `work` with the page's own saves held back. */
  const holding = async <T>(work: () => Promise<T>): Promise<T | null> => {
    if (state.running) return null;
    set({ running: true });
    window.addEventListener('beforeunload', warnOnLeave);
    let release: (() => void) | null = null;
    try {
      release = await holdPage();
      return release ? await work() : null;
    } finally {
      release?.();
      window.removeEventListener('beforeunload', warnOnLeave);
      set({ running: false });
    }
  };

  /** A start sent again under its key answers with what it began. A look at the lock can be in its way for a moment. */
  const started = async <T extends { status: string }>(send: () => Promise<T>): Promise<T | null> => {
    const first = await orNull(send());
    if (first && first.status !== 'busy') return first;
    await wait(1000);
    return (await orNull(send())) ?? first;
  };

  const fillCount = async (at: StoppedReset) => {
    if (at.count !== null) return;
    const preview = await orNull(client.previewPutBack(at.putBack));
    if (preview?.status !== 'ready' || state.sheet?.kind !== 'stopped' || state.sheet.at.revision !== at.revision) return;
    set({ sheet: { ...state.sheet, at: { ...state.sheet.at, count: preview.back } } });
  };
  const showStopped = (at: StoppedReset) => {
    closed = null;
    open({ kind: 'stopped', at, busy: false });
    void fillCount(at);
    void look();
  };

  const readFacts = async (mine: number, note: SheetNote | null = null) => {
    const read = await orNull(client.read());
    if (mine !== turn || state.running) return;
    if (read?.status === 'ready') {
      set({ offered: true });
      patchAsk({ facts: read, note, off: false });
      if (read.editing) void waitForEditor(mine);
    } else if (read?.status === 'none') {
      set({ offered: false });
      patchAsk({ note: NO_TEMPLATE, off: true });
    } else if (state.sheet?.kind === 'ask' && state.sheet.facts?.editing && (read === null || read.reason === 'unavailable')) {
      // One read of the wait failed: the next one may not.
      void waitForEditor(mine);
    } else patchAsk({ note: read && read.reason !== 'unavailable' ? { tone: 'bad', lead: read.error } : NOT_READ, off: true });
  };
  /** Reset is off while someone else is editing, and on again once they are done. */
  const waitForEditor = async (mine: number) => {
    await wait(EDITING_MS);
    const { sheet } = state;
    if (!active || mine !== turn || sheet?.kind !== 'ask' || sheet.busy || !sheet.facts?.editing) return;
    await readFacts(mine, sheet.note);
  };

  /** Finds a reset that stopped part way, whoever began it, and follows it while it matters here. */
  async function look(): Promise<void> {
    if (looking) return;
    looking = true;
    let last: string | null = null;
    let misses = 0;
    /** Set once one was met: how often this page had changed the runsheet when it was last seen. */
    let met: number | null = null;
    try {
      while (active && !state.running) {
        const now = await orNull(client.readOpen());
        if (!active || state.running) return;
        const { sheet } = state;
        if (now?.status !== 'open') {
          if (now === null || (now.status === 'failed' && now.reason === 'unavailable')) {
            misses += 1;
            if (misses < LOOK_TRIES) {
              await wait(LOOK_MS);
              continue;
            }
          }
          found = null;
          if (now?.status !== 'none') return;
          if (sheet?.kind === 'stopped' && met === null) {
            // The answers were lost, not the reset: it ended, or never began. The sheet stays, as its two ways on
            // find out which, and the runsheet is read again.
            changed();
            return;
          }
          if (sheet?.kind === 'stopped') set({ sheet: null });
          // Someone finished it or put it back. What this page did itself is reloaded already.
          if (met === state.epoch) changed();
          if (sheet?.kind === 'ask' && sheet.off) await readFacts(turn);
          return;
        }
        misses = 0;
        met = state.epoch;
        const mark = `${now.revision}.${now.done}`;
        if (now.running || last !== mark) {
          // On its way somewhere: what is on screen about a stopped one is no longer so.
          if (sheet?.kind === 'stopped' && (now.running || now.revision !== sheet.at.revision)) set({ sheet: null });
          last = now.running ? null : mark;
          await wait(LOOK_MS);
          continue;
        }
        if (sheet?.kind === 'stopped' || sheet?.kind === 'back') {
          await wait(WATCH_MS);
          continue;
        }
        found = now;
        offerFound();
        return;
      }
    } finally {
      looking = false;
    }
  }
  /** Shows the stopped reset that was found, unless it would cover unsaved changes or was closed before. */
  const offerFound = () => {
    const { sheet } = state;
    // The person who opened the sheet asked for it.
    if (!found || (quiet && sheet?.kind !== 'ask') || state.running) return;
    if (sheet && sheet.kind !== 'ask') return;
    if (!sheet && closed === found.revision) return;
    const { revision, kind, template, putBack } = found;
    found = null;
    // The look that found it ends with this turn of the loop, so the next one starts after it.
    void Promise.resolve().then(() => showStopped({ revision, kind, template, putBack, count: null }));
  };

  const finish = (end: RunEnd, at: StoppedReset): void => {
    if (end.how === 'unchanged') return;
    requestKey = newKey();
    if (end.how === 'done') {
      turn += 1;
      set({
        sheet: null,
        toast: at.kind === 'reset' ? { message: `Reset to ${at.template}.`, undo: at.revision } : { message: 'Your runsheet is back as it was.' },
      });
    } else if (end.how === 'differs') open({ kind: 'differs', activities: end.activities });
    else if (end.replaced) {
      set({ sheet: null });
      void look();
    } else showStopped({ ...at, error: end.error });
    changed();
  };

  const reset = async (): Promise<void> => {
    const { sheet } = state;
    if (sheet?.kind !== 'ask' || sheet.busy || sheet.off || !sheet.facts || sheet.facts.editing || sheet.facts.blocked) return;
    const { facts } = sheet;
    const mine = turn;
    patchAsk({ busy: true, note: null });
    const over = await holding(async () => {
      const answer = await started(() => client.start({ requestKey, seen: facts.seen }));
      if (answer?.status !== 'started') return { answer };
      return { answer, end: await runSteps(client, answer.revision, false, wait) };
    });
    if (over?.end && over.end.how !== 'unchanged') {
      const { revision } = over.answer;
      return finish(over.end, { revision, kind: 'reset', template: facts.template.name, putBack: revision, count: facts.activityCount });
    }
    const answer = over?.answer ?? null;
    // Only a start that got no answer is sent again under the same key.
    if (answer) requestKey = newKey();
    if (over?.end) {
      return patchAsk({ busy: false, note: over.end.how === 'unchanged' && over.end.error ? { tone: 'bad', lead: over.end.error } : NOT_RESET });
    }
    switch (answer?.status) {
      case 'changed':
        patchAsk({ busy: false, facts: answer.facts, note: { tone: 'warn', lead: 'The runsheet or the template changed.', rest: 'Check and reset again.' } });
        if (answer.facts.editing) void waitForEditor(mine);
        return;
      case 'editing':
        patchAsk({ busy: false, facts: { ...facts, editing: { name: answer.name, activity: answer.activity } } });
        return waitForEditor(mine);
      case 'refused':
        return patchAsk({ busy: false, facts: { ...facts, blocked: { activity: answer.activity, reason: answer.reason } } });
      case 'busy':
        patchAsk({ busy: false, note: busyNote(answer.by), off: true });
        return look();
      case 'none':
        set({ offered: false });
        return patchAsk({ busy: false, note: NO_TEMPLATE, off: true });
      case 'failed':
        return patchAsk({ busy: false, note: answer.reason === 'unavailable' ? NOT_RESET : { tone: 'bad', lead: answer.error, rest: 'Nothing was changed.' } });
      default:
        return patchAsk({ busy: false, note: NOT_RESET });
    }
  };

  const ask = async (note: SheetNote | null = null): Promise<void> => {
    if (state.running) return;
    const mine = open({ kind: 'ask', facts: null, note: null, off: false, busy: false });
    const now = await orNull(client.readOpen());
    if (mine !== turn) return;
    if (now?.status === 'open') {
      if (now.running) patchAsk({ note: busyNote(now.by), off: true });
      else if (closed === now.revision) {
        const { revision, kind, template, putBack } = now;
        return showStopped({ revision, kind, template, putBack, count: null });
      }
      return look();
    }
    await readFacts(mine, note);
  };

  /** Starts a put back of the runsheet saved with `revision` and runs it to its end. */
  const putBack = async (revision: number, preview: PutBackPreview): Promise<{ end: PutBackEnd; at: StoppedReset }> => {
    const at: StoppedReset = { revision, kind: 'put-back', template: '', putBack: revision, count: preview.back };
    const key = newKey();
    const end = await holding(async (): Promise<PutBackEnd> => {
      const answer = await started(() => client.startPutBack({ revision, requestKey: key, seen: preview.seen }));
      switch (answer?.status) {
        case 'started':
          at.revision = answer.revision;
          return runSteps(client, answer.revision, false, wait);
        case 'changed':
          return { how: 'changed', preview: answer.preview };
        case 'busy':
          return { how: 'unchanged', error: `${answer.by ?? 'Someone else'} is resetting this runsheet.` };
        case 'failed':
          return { how: 'unchanged', ...(answer.reason === 'unavailable' ? {} : { error: answer.error }) };
        default:
          return { how: 'unchanged' };
      }
    });
    return { end: end ?? { how: 'unchanged' }, at };
  };

  const confirmBack = async (): Promise<void> => {
    const { sheet } = state;
    if (sheet?.kind !== 'back' || sheet.busy || !sheet.preview) return;
    patchBack({ busy: true, note: null });
    const { end, at } = await putBack(sheet.revision, sheet.preview);
    if (end.how === 'changed') {
      return patchBack({ busy: false, preview: end.preview, note: { tone: 'warn', lead: 'The runsheet changed again.', rest: 'Check and put it back again.' } });
    }
    if (end.how === 'unchanged') return patchBack({ busy: false, note: end.error ? { tone: 'bad', lead: end.error, rest: NOTHING } : NOT_PUT_BACK });
    finish(end, at);
  };

  /** Reads what a put back would undo. With nothing done since, it goes ahead without asking. */
  const askBack = async (revision: number, from: StoppedReset | null): Promise<void> => {
    if (state.running) return;
    const mine = open({ kind: 'back', revision, preview: null, note: null, busy: false, from });
    const preview = await orNull(client.previewPutBack(revision));
    if (mine !== turn) return;
    if (preview?.status !== 'ready') {
      return patchBack({ note: preview && preview.reason !== 'unavailable' ? { tone: 'bad', lead: preview.error } : NOT_READ });
    }
    patchBack({ preview });
    if (isUntouched(preview) && !preview.editing) await confirmBack();
  };

  return {
    channelId,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => state,
    /** The workspace says how its own saves are held back. */
    setPage(hold: typeof holdPage) {
      holdPage = hold;
    },
    /** Reloads the plan after the activities changed as a whole. */
    setOnChanged(run: () => void) {
      onChanged = run;
    },
    /** On screen: looks for a stopped reset, then whether there is a template to go back to. */
    async begin(): Promise<void> {
      active = true;
      const { sheet } = state;
      if (sheet?.kind === 'ask' && !sheet.busy && sheet.facts?.editing) void waitForEditor(turn);
      await look();
      if (!active || state.offered !== null || state.sheet || state.running) return;
      const read = await orNull(client.read());
      if (!active || state.offered !== null) return;
      // One that could not be read is offered all the same: the sheet reads again and says why.
      set({ offered: read === null || read.status === 'ready' || (read.status === 'failed' && read.reason === 'unavailable') });
    },
    /** Off screen. What runs goes on to its end. */
    rest() {
      active = false;
    },
    look,
    /** Someone else replaced the activities. */
    changedElsewhere: changed,
    /** While changes are unsaved a stopped reset found does not cover them. */
    setQuiet(on: boolean) {
      quiet = on;
      offerFound();
    },
    ask: () => ask(),
    reset,
    /** Goes on with the reset or put back that stopped. */
    async tryAgain(): Promise<void> {
      const { sheet } = state;
      if (sheet?.kind !== 'stopped' || sheet.busy) return;
      const { at } = sheet;
      set({ sheet: { ...sheet, busy: true } });
      const end = (await holding(() => runSteps(client, at.revision, true, wait))) ?? { how: 'stopped' as const, error: at.error };
      if (end.how !== 'unchanged') return finish(end, at);
      // Given up on the server with nothing written: it starts anew.
      set({ sheet: null });
      return at.kind === 'reset' ? ask(NOT_RESET) : askBack(at.putBack, null);
    },
    putItBack: () => (state.sheet?.kind === 'stopped' && !state.sheet.busy ? askBack(state.sheet.at.putBack, state.sheet.at) : Promise.resolve()),
    confirmBack,
    /** Undo in the message after a reset. */
    undo: () => (state.toast?.undo === undefined ? Promise.resolve() : askBack(state.toast.undo, null)),
    /** Reads again after the sheet could not. */
    retry(): Promise<void> {
      const { sheet } = state;
      if (sheet?.kind === 'back') return askBack(sheet.revision, sheet.from);
      return sheet?.kind === 'ask' ? ask() : Promise.resolve();
    },
    /** X, Cancel, Escape, Back. Not while a reset runs. */
    close() {
      const { sheet, running } = state;
      if (!sheet || running) return;
      if (sheet.kind === 'back' && sheet.from) return showStopped(sheet.from);
      if (sheet.kind === 'stopped') closed = sheet.at.revision;
      turn += 1;
      set({ sheet: null });
    },
    clearToast: () => set({ toast: null }),
    /** Version history's Restore on a version from before a reset or put back. */
    history: {
      preview: (revision: number): Promise<PreviewPutBackResult> => client.previewPutBack(revision),
      async restore(revision: number, preview: PutBackPreview): Promise<PutBackEnd> {
        const { end, at } = await putBack(revision, preview);
        if (end.how === 'stopped') finish(end, at);
        else if (end.how === 'done' || end.how === 'differs') {
          set({ toast: null });
          changed();
        }
        return end;
      },
    },
  };
}

export type ResetController = ReturnType<typeof createResetController>;
