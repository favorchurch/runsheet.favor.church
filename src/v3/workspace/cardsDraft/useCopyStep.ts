'use client';

/**
 * A copy into this runsheet (issue 543, M8) as the workspace keeps it: one step of the shared undo, and the message
 * with its own Undo once the sheet is gone.
 */
import { useEffect, useRef, type MutableRefObject } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import type { CopiedRows } from '@/v3/actions/ServiceActions';
import type { HistoryStep, StepResult, TableHistory } from '@/v3/bulk/history/tableHistory';
import { createCopyState, readStamp, redoAtOnce, undoAtOnce, walkInDraft, type CopyTable, type CopyUndoClient, type CopyWalk } from '@/v3/draft/copyUndo';
import { reportActionError } from '@/v3/recovery/appUpdate';

/** What the shared undo calls a copy. Rock numbers its activities from 1, and a draft's new rows count down from -1. */
export const COPY_STEP = { id: Number.MIN_SAFE_INTEGER, title: 'Copied rows' } as const;

/** A copy is taken back in several calls, and some may have run before the update. */
const OUTDATED_COPY = 'It may not have finished. Reload the page first.';

export interface CopyStepOptions {
  copied: CopiedRows | undefined;
  client: CopyUndoClient | undefined;
  plan: ServicePlan;
  history: TableHistory;
  offline: boolean;
  /** The workspace's one-write-at-a-time guard. */
  busyRef: MutableRefObject<boolean>;
  setBusy: (busy: boolean) => void;
  /** The Table's draft, while it is what is on screen. */
  table: () => CopyTable | undefined;
  /** Reloads the plan from Rock. */
  refresh: () => void;
  said: (message: string, undo?: HistoryStep) => void;
  /** Says why a step was not applied. */
  refused: (message: string) => void;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const changedSince = (left: readonly string[]) => `changed since: ${left.join(', ')}.`;
/** A receipt is taken up once, also when React runs an effect twice. */
const taken = new WeakSet<object>();

export function useCopyStep(options: CopyStepOptions) {
  const latest = useRef(options);
  latest.current = options;
  const step = useRef<{ receipt: object; step: HistoryStep } | null>(null);
  /** The step whose own message asked for it: stored at once, also in the Table (M8). */
  const pressed = useRef<HistoryStep | null>(null);
  const skipped = useRef('');
  const { copied, plan } = options;
  const receipt = copied?.channelId === plan.channelId ? copied.receipt : undefined;
  const message = receipt ? copied?.message : undefined;

  useEffect(() => {
    const { client, history, refresh } = latest.current;
    if (!receipt || taken.has(receipt)) return;
    taken.add(receipt);
    refresh();
    if (!client || receipt.addedItemIds.length + receipt.updatedRows.length === 0) return;
    const state = createCopyState(receipt, client);
    const restored = (from: number, to: number) => history.alias(history.resolve(from), to);
    const resolve = (id: number) => history.resolve(id);
    const run = async (way: 'undo' | 'redo', own: HistoryStep): Promise<StepResult> => {
      const atOnce = pressed.current === own;
      pressed.current = null;
      const now = latest.current;
      const table = atOnce ? undefined : now.table();
      const refused = (why: string): StepResult => {
        now.refused(`Could not ${way} the copy. ${why}`.trim());
        return 'later';
      };
      let walk: CopyWalk;
      if (table) walk = await walkInDraft(state, way, table, now.plan, client, restored);
      else {
        if (now.offline) return refused('It needs a connection.');
        while (now.busyRef.current) await sleep(30);
        now.busyRef.current = true;
        now.setBusy(true);
        try {
          walk = way === 'undo' ? await undoAtOnce(state, client, resolve) : await redoAtOnce(state, client, restored, resolve);
        } catch (error) {
          if (reportActionError(error)) return refused(OUTDATED_COPY);
          return refused('It may not have finished. Reloading from Rock.');
        } finally {
          now.busyRef.current = false;
          now.setBusy(false);
          // Whatever came of it, what Rock holds is read again.
          latest.current.refresh();
          // Until that is on screen, the Table's rows are the ones from before.
          state.seen = readStamp(client);
        }
      }
      if (walk.result === 'later') {
        // The plan on screen may be what it waits for: trying again must find a newer one.
        if (table && !latest.current.offline) latest.current.refresh();
        return refused(walk.error ?? '');
      }
      skipped.current = `Nothing was ${way === 'undo' ? 'taken back' : 'put back'}, ${changedSince(walk.left)}`;
      if (walk.result === true && walk.left.length > 0) latest.current.said(`Left as it is, ${changedSince(walk.left)}`);
      return walk.result;
    };
    history.seal();
    // A step lent to the Table's draft is given back when the draft is emptied (issue 542): what it kept goes with it.
    const memo = () => {
      const kept = { added: [...state.added], fields: [...state.fields], reverted: [...state.reverted], removed: [...state.removed] };
      return () => void Object.assign(state, kept);
    };
    const own: HistoryStep = history.record({ about: { id: COPY_STEP.id }, undo: () => run('undo', own), redo: () => run('redo', own), memo });
    step.current = { receipt, step: own };
  }, [receipt]);

  useEffect(() => {
    if (!message) return;
    latest.current.said(message, step.current && step.current.receipt === receipt ? step.current.step : undefined);
  }, [message, receipt]);

  return {
    /** The message's Undo is about to run this step. */
    pressed: (own: HistoryStep) => {
      if (step.current?.step === own) pressed.current = own;
    },
    /** What to say when nothing of the step could be applied. */
    skippedWords: () => skipped.current,
  };
}
