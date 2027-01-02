'use client';

/**
 * Convert to section and Section timing in Cards (runsheet 255): the open sheet, the change it sends at once
 * through applySectionChange, and the step of Undo each stored change leaves. A step sends the inverse Rock
 * answered with, as it was given.
 */
import { useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import type { ApplySectionChangeResult, SectionChange } from '@/lib/v3/sections/change/types';
import type { HistoryStep, StepResult, TableHistory } from '@/v3/bulk/history/tableHistory';
import { newOpId } from '@/v3/offline/draft';
import { OUTDATED_CHANGE, OUTDATED_UNSURE, reportActionError } from '@/v3/recovery/appUpdate';
import type { WorkspaceActions } from '@/v3/workspace/types';
import { rowsAfter, type SheetMode, type SheetStart } from './model';
import { SectionSheet, type SheetAnswer } from './SectionSheet';

export interface SectionSheetAsk {
  id: number;
  mode: SheetMode;
  /** A fixture's choice of what the sheet opens with. */
  start?: SheetStart;
}

export interface SectionChangesOptions {
  plan: ServicePlan;
  /** The stored rows, as they are now. */
  rows: readonly PlanActivity[];
  actions?: WorkspaceActions;
  offline: boolean;
  /** A Global runsheet is read on the viewer's clock: the sheet shows and reads times on it. */
  shift: number;
  history: TableHistory;
  /** The workspace's one-write-at-a-time guard. */
  busyRef: MutableRefObject<boolean>;
  setBusy: (busy: boolean) => void;
  channelRef: MutableRefObject<number>;
  /** Lays what Rock now holds onto the rows on screen, and onto the plan an open draft stands on. */
  stored: (update: (rows: readonly PlanActivity[]) => PlanActivity[]) => void;
  /** With the Table's draft on screen a step changes the draft and sends nothing. Null when there is none. */
  draftStep: () => ((change: SectionChange) => StepResult) | null;
  /** Says a change was stored, with its Undo. */
  said: (message: string, undo: HistoryStep) => void;
  fail: (message: string) => void;
  /** The row's title, by the name this visit knows it by. */
  titleOf: (id: number) => string;
  initial?: SectionSheetAsk;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useSectionChanges(options: SectionChangesOptions) {
  const latest = useRef(options);
  latest.current = options;
  const [ask, setAsk] = useState<SectionSheetAsk | null>(options.initial ?? null);

  /** What Rock may hold: changes sent, and not answered or not confirmed, by request key and by the sheet they came from. */
  const unsure = useRef(new Set<string>());

  /**
   * Sends one change and lays what was stored. Null when no answer came: Rock may hold it. `from` names the sheet, so
   * a later try of it, opened again and under a new key, still knows of the earlier one.
   */
  const send = async (change: SectionChange, requestKey: string, from?: string): Promise<ApplySectionChangeResult | null> => {
    const { busyRef, setBusy, channelRef } = latest.current;
    while (busyRef.current) await sleep(30);
    const apply = latest.current.actions?.applySectionChange;
    if (!apply) return { status: 'failed', reason: 'invalid', error: 'Sections cannot be changed here.' };
    busyRef.current = true;
    setBusy(true);
    const channel = channelRef.current;
    const marks = from ? [requestKey, from] : [requestKey];
    const unsettled = () => marks.forEach((mark) => unsure.current.add(mark));
    try {
      const result = await apply({ ...change, requestKey });
      if (result.status === 'failed' && result.reason === 'rock-error') unsettled();
      // Refused for the sign-in, it says nothing of an earlier try.
      else if (result.status !== 'failed' || result.reason !== 'unauthorized') marks.forEach((mark) => unsure.current.delete(mark));
      // Another service is open now: the answer is not about what is on screen.
      if (channelRef.current !== channel) return null;
      if (result.status === 'saved') {
        latest.current.stored((rows) => rowsAfter(latest.current.plan, rows, change, result.saved, result.insertedItemId));
      }
      latest.current.actions?.refresh?.();
      return result;
    } catch (error) {
      // The reason is one that keeps the step of Undo, and is not shown.
      if (reportActionError(error)) return { status: 'failed', reason: 'unauthorized', error: marks.some((mark) => unsure.current.has(mark)) ? OUTDATED_UNSURE : OUTDATED_CHANGE };
      unsettled();
      if (channelRef.current === channel) latest.current.actions?.refresh?.();
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  /** `change` with every row by the id it has now: a row brought back by Undo has a new one. */
  const resolved = ({ fields, insert, remove }: SectionChange): SectionChange => {
    const { history } = latest.current;
    return {
      fields: fields.map((one) => ({ ...one, itemId: history.resolve(one.itemId) })),
      ...(insert ? { insert: { ...insert, beforeItemId: insert.beforeItemId === null ? null : history.resolve(insert.beforeItemId) } } : {}),
      ...(remove ? { remove: { ...remove, itemId: history.resolve(remove.itemId) } } : {}),
    };
  };

  /**
   * Records one stored change as a step: `back` takes it away and `forward` makes it again. `insertedId` is the
   * heading it made, which a Redo makes again under a new id.
   */
  const record = (id: number, forward: SectionChange, back: SectionChange, insertedId: number | null = null): HistoryStep => {
    let state = { forward, back, key: newOpId(), insertedId };
    const run = async (way: 'undo' | 'redo'): Promise<StepResult> => {
      const change = resolved(way === 'undo' ? state.back : state.forward);
      const drafted = latest.current.draftStep();
      if (drafted) return drafted(change);
      // Sent again after no answer it keeps its key, so nothing is made twice.
      const result = await send(change, state.key);
      const verb = way === 'undo' ? 'undo' : 'redo';
      const name = latest.current.titleOf(id);
      if (!result) {
        latest.current.fail(`Could not ${verb} "${name}". It could not be confirmed. Reloading from Rock.`);
        return 'later';
      }
      if (result.status === 'conflict') {
        state = { ...state, key: newOpId() };
        return 'changed';
      }
      if (result.status !== 'saved') {
        latest.current.fail(`Could not ${verb} "${name}". ${result.error}`);
        if (result.reason === 'not-found') return 'gone';
        // Refused for what the runsheet holds now: kept, it would fail on every press and hold back older steps.
        return result.reason === 'rejected' || result.reason === 'invalid' ? 'changed' : 'later';
      }
      const { history } = latest.current;
      const made = result.insertedItemId;
      if (made !== null && state.insertedId !== null) history.alias(history.resolve(state.insertedId), made);
      const inverse = result.inverse;
      state = {
        forward: way === 'undo' ? (inverse ?? state.forward) : state.forward,
        back: way === 'redo' ? (inverse ?? state.back) : state.back,
        key: newOpId(),
        insertedId: made ?? state.insertedId,
      };
      return true;
    };
    const { history } = latest.current;
    history.seal();
    return history.record({
      about: { id },
      undo: () => run('undo'),
      redo: () => run('redo'),
      memo: () => {
        const stood = state;
        return () => void (state = stood);
      },
    });
  };

  /** Sends what the sheet's Save holds, and on success closes it and offers Undo. */
  const save = async ({ id, mode }: SectionSheetAsk, change: SectionChange, key: string): Promise<SheetAnswer> => {
    const name = latest.current.titleOf(id);
    const result = await send(change, key, `${mode} ${id}`);
    if (!result) return { status: 'failed', unanswered: true };
    if (result.status === 'conflict') {
      return { status: 'failed', unanswered: false, message: `${result.by?.displayName ?? 'Someone else'} changed this since. Close this and open it again.` };
    }
    if (result.status !== 'saved') return { status: 'failed', unanswered: result.reason === 'rock-error' || result.error === OUTDATED_UNSURE, message: result.error };
    setAsk(null);
    if (result.inverse) {
      const step = record(id, change, result.inverse, result.insertedItemId);
      latest.current.said(mode === 'convert' ? `"${name}" is now a section.` : `"${name}" timing saved.`, step);
    }
    return { status: 'saved' };
  };

  return {
    ask,
    convert: (id: number) => setAsk({ id, mode: 'convert' }),
    timing: (id: number) => setAsk({ id, mode: 'timing' }),
    close: () => setAsk(null),
    record,
    /**
     * The sheet over the stored rows. `draft` is the open editor's: for a heading it has not saved yet the sheet
     * reads the draft's rows, and Done puts that heading's set time into it.
     */
    sheet(draft?: { rows: readonly PlanActivity[]; set: (itemId: number, field: string, value: string) => void }): ReactNode {
      if (!ask) return null;
      const { plan, offline } = latest.current;
      const rows = ask.id < 0 ? draft?.rows : latest.current.rows;
      if (!rows?.some((row) => row.id === ask.id)) return null;
      return (
        <SectionSheet
          key={`${ask.id}:${ask.mode}`}
          rows={rows}
          id={ask.id}
          mode={ask.mode}
          serviceStart={plan.serviceStartMinutes + latest.current.shift}
          start={ask.start}
          offline={offline}
          drafting={ask.id < 0}
          fixedMinutes={ask.id < 0}
          save={async (change, key) => {
            if (ask.id > 0) return save(ask, change, key);
            for (const one of change.fields) draft?.set(one.itemId, one.field, one.value);
            setAsk(null);
            return { status: 'saved' };
          }}
          onClose={() => setAsk(null)}
        />
      );
    },
  };
}
