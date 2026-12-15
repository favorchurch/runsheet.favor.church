'use client';

import { useEffect, useRef, useState } from 'react';
import { MIN_UPCOMING, upcomingCountMessage, type BatchMode, type BatchOptions } from '@/lib/v3/batch/batchPlan';
import type { CreateBatchInput } from '@/server-actions/v3/batch/createBatch';
import { buildCreateInput, type NewServiceForm } from '@/v3/services/model';
import type { ServiceActions } from '@/v3/services/types';
import {
  availableModes,
  buildPreview,
  parseCount,
  type CreateFor,
  type KnownRunsheet,
  type Preview,
  type RunRow,
} from './model';

export type BatchOptionsState = { status: 'loading' } | { status: 'ready'; options: BatchOptions } | { status: 'error' };

/** One batch being created, or its result. */
export interface BatchRun {
  mode: BatchMode;
  rows: RunRow[];
  phase: 'run' | 'done';
  /** 1-based position of the row being created in this round, and the round's size. */
  k: number;
  total: number;
  /** Everything createBatch needs except the row keys. */
  input: Omit<CreateBatchInput, 'only'>;
  /** "Start from" was a template, for the result copy. */
  fromTemplate: boolean;
}

/** Fixtures and tests: start with a choice, loaded options or a run showing. */
export interface InitialBatch {
  mode?: CreateFor;
  count?: number;
  /** Typed text in Number of dates, when it differs from the count. */
  draft?: string;
  /** Show the count error, as after a submit. */
  countError?: boolean;
  options?: BatchOptions;
  run?: BatchRun;
}

interface Choice {
  key: string;
  mode: CreateFor;
  count: number | null;
  draft: string | null;
  error: boolean;
}

export const batchOptionsKey = (form: Pick<NewServiceForm, 'campus' | 'type' | 'date'>, scheduleId: number) =>
  `${form.campus}|${form.type}|${form.date}|${scheduleId}`;

/**
 * Batch create state for the New service sheet: the Rock options for the chosen schedule and date,
 * the "Create for" choice (back to This service only when campus, type, date or schedule change),
 * the Upcoming dates count, the preview, and the one-at-a-time run with Try again.
 */
export function useBatchCreate({
  form,
  scheduleId,
  sessionsOffline,
  actions,
  online,
  known,
  initial,
  onAnyCreated,
}: {
  form: NewServiceForm;
  /** The chosen existing Rock schedule, confirmed by the loaded list; null otherwise. */
  scheduleId: number | null;
  /** Offline with no options loaded: whether Rock's list shows 2 or more sessions of the service. */
  sessionsOffline: boolean;
  actions: ServiceActions;
  online: boolean;
  known: KnownRunsheet[];
  initial?: InitialBatch;
  onAnyCreated?: () => void;
}) {
  const key = scheduleId ? batchOptionsKey(form, scheduleId) : null;
  const [cache, setCache] = useState<Record<string, BatchOptionsState>>(() =>
    key && initial?.options ? { [key]: { status: 'ready', options: initial.options } } : {},
  );
  const cacheRef = useRef(cache);
  cacheRef.current = cache;
  const fromInitial = (k: string): Choice | null =>
    initial?.mode
      ? { key: k, mode: initial.mode, count: initial.count ?? null, draft: initial.draft ?? null, error: Boolean(initial.countError) }
      : null;
  const [choice, setChoice] = useState<Choice | null>(() => (key ? fromInitial(key) : null));
  // An initial choice given before the schedule list confirms the schedule applies to the first one confirmed.
  const pending = useRef(!key);
  // Changing campus, type, date or schedule returns the choice to This service only, also on a change back.
  useEffect(() => {
    // A key that goes away (date cleared, list failed or lacking the schedule) also ends the choice.
    if (key) setChoice((c) => (c && c.key !== key ? null : c));
    else if (!pending.current) setChoice(null);
  }, [key]);
  useEffect(() => {
    if (!key || !pending.current) return;
    pending.current = false;
    setChoice((c) => c ?? fromInitial(key));
    // Only the first confirmed key takes the initial choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const [run, setRun] = useState<BatchRun | null>(initial?.run ?? null);
  const createdRef = useRef(onAnyCreated);
  createdRef.current = onAnyCreated;

  const { getBatchOptions } = actions;
  useEffect(() => {
    if (!key || !getBatchOptions || !online) return;
    // A failed load is tried again when the schedule is chosen again or the connection returns.
    const known = cacheRef.current[key];
    if (known && known.status !== 'error') return;
    const [campus, type, date, id] = key.split('|');
    setCache((all) => ({ ...all, [key]: { status: 'loading' } }));
    getBatchOptions({ campus, type, date, scheduleId: Number(id) })
      .then(
        (result): BatchOptionsState => (result.ok ? { status: 'ready', options: result.options } : { status: 'error' }),
        (): BatchOptionsState => ({ status: 'error' }),
      )
      .then((state) => setCache((all) => ({ ...all, [key]: state })));
  }, [key, online, getBatchOptions]);

  const cached = key ? cache[key] : undefined;
  const options = cached?.status === 'ready' ? cached.options : null;
  // Batch needs createBatch; offline, the options loaded earlier (or the sessions Rock listed) show disabled.
  const modes: BatchMode[] = !actions.createBatch
    ? []
    : options
      ? availableModes(options)
      : !online && sessionsOffline
        ? ['sessions']
        : [];

  const live = choice && choice.key === key ? choice : null;
  const mode: CreateFor = online && live && live.mode !== 'one' && modes.includes(live.mode) ? live.mode : 'one';
  const max = options?.upcoming?.max ?? 0;
  const count = Math.min(max, Math.max(MIN_UPCOMING, live?.count ?? options?.upcoming?.defaultCount ?? MIN_UPCOMING));
  const draft = live?.draft ?? String(count);
  const countError = mode === 'upcoming' && live?.error ? upcomingCountMessage(max) : null;
  const preview: Preview | null = buildPreview(options, mode, count, known);

  const patch = (next: Partial<Choice>) => {
    if (!key) return;
    setChoice((c) => ({
      key,
      mode: c && c.key === key ? c.mode : 'one',
      count: c && c.key === key ? c.count : null,
      draft: c && c.key === key ? c.draft : null,
      error: false,
      ...next,
    }));
  };

  const setMode = (next: CreateFor) => patch({ mode: next });
  const setDraft = (text: string) => {
    const n = parseCount(text, max);
    patch(n === null ? { draft: text, count } : { draft: text, count: n });
  };
  const step = (delta: number) => {
    const n = Math.min(max, Math.max(MIN_UPCOMING, count + delta));
    patch({ count: n, draft: String(n) });
  };

  const execute = async (base: BatchRun) => {
    const create = actions.createBatch;
    if (!create) return;
    const queue = base.rows.filter((r) => r.state === 'wait').map((r) => r.key);
    let rows = base.rows;
    // Rock created or already had a row sent in this round: the Services list needs reloading.
    let changed = false;
    for (let i = 0; i < queue.length; i++) {
      const rowKey = queue[i];
      rows = rows.map((r) => (r.key === rowKey ? { ...r, state: 'busy' } : r));
      setRun({ ...base, rows, phase: 'run', k: i + 1, total: queue.length });
      let result: Awaited<ReturnType<typeof create>> | null;
      try {
        result = await create({ ...base.input, only: [rowKey] });
      } catch {
        result = null;
      }
      const got = result?.ok ? result.rows.find((r) => r.key === rowKey) : undefined;
      if (got && got.status !== 'failed') changed = true;
      rows = rows.map((r): RunRow => {
        if (r.key !== rowKey) return r;
        if (got?.status === 'created') return { ...r, state: 'done', channelId: got.channelId, startApplied: got.startApplied };
        if (got?.status === 'skipped') return { ...r, state: 'skip', channelId: got.channelId };
        return { ...r, state: 'fail' };
      });
    }
    setRun({ ...base, rows, phase: 'done', k: queue.length, total: queue.length });
    if (changed) createdRef.current?.();
  };

  /** Starts the batch; 'count' when Number of dates needs fixing (its error now shows). */
  const start = (): 'started' | 'count' | 'nothing' => {
    if (!preview || mode === 'one' || run) return 'nothing';
    if (mode === 'upcoming' && parseCount(draft, max) === null) {
      patch({ draft, count, error: true });
      return 'count';
    }
    if (preview.newCount === 0 || !scheduleId) return 'nothing';
    const createInput = buildCreateInput(form);
    const base: BatchRun = {
      mode,
      rows: preview.rows.map((r) => ({
        key: r.key,
        scheduleId: r.scheduleId,
        date: r.date,
        time: r.time,
        title: r.title,
        state: r.existingId !== null ? 'skip' : 'wait',
        channelId: r.existingId,
      })),
      phase: 'run',
      k: 0,
      total: preview.newCount,
      input: {
        campus: createInput.campus,
        type: createInput.type,
        date: createInput.date,
        scheduleId,
        ...(createInput.templateId ? { templateId: createInput.templateId } : { empty: true }),
        mode,
        ...(mode === 'upcoming' ? { count } : {}),
      },
      fromTemplate: Boolean(createInput.templateId),
    };
    void execute(base);
    return 'started';
  };

  /** Try again: only the rows marked Not created, never offline. */
  const retry = () => {
    if (!run || run.phase !== 'done' || !online) return;
    if (!run.rows.some((r) => r.state === 'fail')) return;
    void execute({ ...run, rows: run.rows.map((r) => (r.state === 'fail' ? { ...r, state: 'wait' } : r)) });
  };

  return {
    options,
    modes,
    mode,
    setMode,
    max,
    count,
    draft,
    setDraft,
    step,
    countError,
    preview,
    /** A batch option is chosen: the sheet's primary creates the preview's rows. */
    active: mode !== 'one' && preview !== null,
    run,
    start,
    retry,
  };
}

export type BatchCreate = ReturnType<typeof useBatchCreate>;
