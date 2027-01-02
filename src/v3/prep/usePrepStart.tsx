'use client';

/**
 * The prep start in the workspace (issue 543, part D): the line, its sheet, the typed time the device keeps, and the
 * step of the shared undo each change leaves (M8). It never joins the runsheet's draft: a change and its step are
 * stored at once, in the Table too.
 */
import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { ChangePrepStartResult, StoredPrepStart } from '@/server-actions/v3/prep/types';
import type { HistoryStep, StepResult, TableHistory } from '@/v3/bulk/history/tableHistory';
import { DiscardedToast } from '@/v3/draft/ui/DiscardedToast';
import { FoundDialog } from '@/v3/draft/ui/FoundDialog';
import { OUTDATED_CHANGE, reportActionError } from '@/v3/recovery/appUpdate';
import type { GlobalViewerTime } from '@/v3/workspace/globalTime';
import { forgetPrep, keepPrep, keptPrepKey, loadPrep, type KeptPrep } from './kept';
import { fromInput, prepDay, shownClock, spanWords, toInput, type PrepTimes } from './model';
import { PrepSheet } from './PrepSheet';
import { isUnconfirmed, type PrepHost, type PrepSheetStart } from './types';

/** What the shared undo calls a step of prep. Rock numbers its activities from 1. */
export const PREP_STEP = { id: 0, title: 'Prep start' } as const;

export interface PrepStartOptions {
  host: PrepHost | undefined;
  channelId: number;
  /** The runsheet's start as shown, on its own clock. */
  start: number;
  /** The stored rows. */
  rows: readonly PlanActivity[];
  globalTime?: GlobalViewerTime;
  /** Someone who may edit now, with nothing waiting for Save where the line stands (M6). */
  pressable: boolean;
  /** No draft is open, found or still being read: a kept time may be offered. */
  settled: boolean;
  offline: boolean;
  /** The service is running. */
  live: boolean;
  history: TableHistory;
  /** The workspace's one-write-at-a-time guard. */
  busyRef: MutableRefObject<boolean>;
  setBusy: (busy: boolean) => void;
  /** Runs it at once with nothing unsaved in Cards' editor, else asks the released question first. */
  ask: (action: () => void) => void;
  /** Reloads the plan from Rock. */
  refresh: () => void;
  /** Says a change was stored, with its Undo. */
  said: (message: string, undo?: HistoryStep) => void;
  /** Takes a message on screen away. */
  hush: () => void;
  /** Says why a step was not applied. */
  refused: (message: string) => void;
}

interface Open {
  channelId: number;
  start: PrepSheetStart;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const sameStored = (a: StoredPrepStart, b: StoredPrepStart) => (a ?? '') === (b ?? '');

export function usePrepStart(options: PrepStartOptions) {
  const latest = useRef(options);
  latest.current = options;
  const { host, channelId, start, offline } = options;
  const client = host?.client;
  const [open, setOpen] = useState<Open | null>(host?.initial ? { channelId, start: host.initial } : null);
  const [dropped, setDropped] = useState<{ key: number; channelId: number; typed: string; unsure: boolean } | null>(null);
  /** The open sheet holds a time that is not saved. */
  const [typing, setTyping] = useState(false);
  /** When this page last kept a time: it takes away no other tab's. */
  const keptAt = useRef<string | null>(null);
  const [found, setFound] = useState<KeptPrep | null>(null);

  const times: PrepTimes = { event: host?.event ?? null, dateKey: host?.dateKey ?? null, shift: options.globalTime?.shiftMinutes ?? 0 };
  const key = host?.personId === undefined ? null : keptPrepKey(host.personId, channelId);
  const pressable = options.pressable && client !== undefined && !offline;

  /** The typed time the device still has, when saving it would change anything. */
  const kept = (): KeptPrep | null => {
    const one = key === null ? null : loadPrep(key);
    if (!one || !key) return null;
    if (one.typed !== toInput(start + times.shift)) return one;
    forgetPrep(key, one.at);
    return null;
  };
  const keptRef = useRef(kept);
  keptRef.current = kept;

  // Offered once a visit, as a draft is, as soon as the line could be pressed.
  const offered = useRef<string | null>(null);
  const mayOffer = pressable && options.settled && open === null && key !== null;
  useEffect(() => {
    if (!mayOffer || offered.current === key) return;
    offered.current = key;
    setFound(keptRef.current());
  }, [mayOffer, key]);

  const show = (from: PrepSheetStart = {}) => {
    setDropped(null);
    options.hush();
    setOpen({ channelId, start: from });
  };
  const press = () =>
    options.ask(() => {
      const one = keptRef.current();
      if (one) setFound(one);
      else show();
    });
  // With changes waiting for Save, or reading a running service, the offer of a cancelled time is over.
  const mayChange = options.pressable;
  useEffect(() => {
    if (!mayChange) setDropped(null);
  }, [mayChange]);
  const continueFound = (one: KeptPrep) => {
    keptAt.current = one.at;
    setFound(null);
    // Someone else moved it since: both times show.
    show({ typed: one.typed, ...(one.start === start ? {} : { clash: { by: null, start } }) });
  };

  /** One write at a time. Null when no answer came, or another service is open by then. */
  const send = async (work: () => Promise<ChangePrepStartResult>): Promise<ChangePrepStartResult | null> => {
    const { busyRef, setBusy } = latest.current;
    while (busyRef.current) await sleep(30);
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await work();
      return latest.current.channelId === channelId ? result : null;
    } catch (error) {
      // The reason is one that keeps the step of Undo, and is not shown.
      return reportActionError(error) ? { status: 'failed', reason: 'unauthorized', error: OUTDATED_CHANGE } : null;
    } finally {
      busyRef.current = false;
      setBusy(false);
      // Whatever came of it, what Rock holds is read again.
      if (latest.current.channelId === channelId) latest.current.refresh();
    }
  };

  /** One step of the shared undo: from `before` to `after`, as Rock held them. */
  const record = (before: StoredPrepStart, after: StoredPrepStart): HistoryStep => {
    // The last press got no answer: Rock may hold it.
    let maybeStored = false;
    const run = async (way: 'undo' | 'redo'): Promise<StepResult> => {
      const [baseValue, restore] = way === 'undo' ? [after, before] : [before, after];
      const now = latest.current;
      const refused = (why: string): StepResult => {
        now.refused(`Could not ${way} the prep start. ${why}`);
        return 'later';
      };
      const unconfirmed = (): StepResult => {
        now.refused('The prep start may have changed. Reloading from Rock.');
        return 'later';
      };
      if (now.offline) return refused('It needs a connection.');
      const result = await send(() => now.host!.client!.undo({ baseValue, restore }));
      if (!result || (result.status === 'failed' && isUnconfirmed(result.error))) {
        maybeStored = true;
        return unconfirmed();
      }
      if (result.status === 'failed' && result.error === OUTDATED_CHANGE && maybeStored) {
        latest.current.refused('The prep start may have changed. Reload the page first.');
        return 'later';
      }
      if (result.status !== 'failed') maybeStored = false;
      if (result.status === 'saved') {
        latest.current.host?.onStart?.(result.startMinutes);
        return true;
      }
      if (result.status === 'conflict') {
        latest.current.host?.onStart?.(result.theirs.startMinutes);
        return 'changed';
      }
      // Refused for what the runsheet holds now: kept, it would hold back every older step.
      return result.reason === 'rejected' || result.reason === 'invalid' || result.reason === 'not-found' ? 'changed' : refused(result.error);
    };
    const { history } = latest.current;
    history.seal();
    return history.record({ about: { id: PREP_STEP.id }, undo: () => run('undo'), redo: () => run('redo') });
  };

  const forget = () => {
    if (key && keptAt.current !== null) forgetPrep(key, keptAt.current);
    keptAt.current = null;
  };
  const clock = shownClock(start, times);
  const day = host ? prepDay(start, times) : null;
  const canChange = Boolean(host && pressable);
  const label = `Change prep start, ${clock}`;
  const emptyLine = (): ReactNode =>
    host ? (
      <p className="v3-prep-empty">
        <span>
          {times.event === null ? 'Starts' : 'Prep starts'} <b>{clock}</b>
          {day ? ` (${day})` : null}
        </span>
        {canChange ? (
          <button type="button" className="v3-prep-empty-b" aria-haspopup="dialog" aria-label={label} onClick={press}>
            <PencilSquareIcon aria-hidden="true" className="v3-ic-s" />
          </button>
        ) : null}
      </p>
    ) : null;

  const sheet =
    open && client && open.channelId === channelId ? (
      <PrepSheet
        key={channelId}
        start={start}
        rows={options.rows}
        times={times}
        code={times.shift === 0 ? undefined : options.globalTime?.code}
        live={options.live}
        offline={offline}
        initial={open.start}
        read={() => client.read()}
        save={async (next, baseValue) => {
          const result = await send(() => client.save({ start: next, baseValue }));
          if (!result) throw new Error('No answer');
          return result;
        }}
        onTyped={(typed, over) => {
          setTyping(typed !== null);
          if (typed === null) return forget();
          // A box emptied on the way to another time leaves the last one kept.
          if (!key || fromInput(typed, 0) === null) return;
          keptAt.current = new Date().toISOString();
          keepPrep(key, { typed, start: over, at: keptAt.current });
        }}
        onStart={(next) => {
          if (next !== latest.current.start) latest.current.host?.onStart?.(next);
        }}
        onSaved={(result, moved) => {
          forget();
          setOpen(null);
          // The plan may have been read again while the save was on its way.
          latest.current.host?.onStart?.(result.startMinutes);
          const step = sameStored(result.previous, result.stored) ? undefined : record(result.previous, result.stored);
          const what = options.rows.length > 0 ? ` Every activity moved ${spanWords(Math.abs(moved))} ${moved > 0 ? 'later' : 'earlier'}.` : '';
          options.said(`Prep starts ${shownClock(result.startMinutes, times)}.${what}`, step);
        }}
        onCancel={(typed, unsure) => {
          setOpen(null);
          if (typed !== null) setDropped((was) => ({ key: (was?.key ?? 0) + 1, channelId, typed, unsure }));
        }}
        onClose={() => setOpen(null)}
      />
    ) : null;

  const elements: ReactNode = client ? (
    <>
      {sheet}
      {found && pressable ? (
        <FoundDialog
          open
          count={1}
          savedAt={found.at}
          activity="the prep start"
          onDiscard={() => {
            if (key) forgetPrep(key, found.at);
            setFound(null);
          }}
          onContinue={() => continueFound(found)}
        />
      ) : null}
      {dropped?.channelId === channelId ? (
        <DiscardedToast
          key={dropped.key}
          count={1}
          text={dropped.unsure ? 'The prep start may have been saved' : 'Change to the prep start discarded'}
          onUndo={() => options.ask(() => show({ typed: dropped.typed }))}
          onExpire={() => setDropped(null)}
        />
      ) : null}
    </>
  ) : null;

  return { emptyLine, canChange, day, label, press, elements, unsaved: open !== null && typing };
}
