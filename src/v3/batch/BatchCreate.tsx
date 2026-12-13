'use client';

import {
  ArrowPathIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  ClockIcon,
  DocumentTextIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  MinusIcon,
  PlusIcon,
} from '@heroicons/react/24/outline';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { BatchMode } from '@/lib/v3/batch/batchPlan';
import { formatShortDate } from '@/v3/services/model';
import { Button, LiveRegion, Note, Spinner, cx } from '@/v3/ui';
import {
  KEEP_OPEN,
  OPEN_ONE,
  OPTION_LABELS,
  RETRY_OFFLINE,
  failureNote,
  optionHint,
  previewSummary,
  progressLabel,
  resultBody,
  resultTitle,
  rowLabel,
  runCounts,
  startNote,
  type CreateFor,
  type RunRow,
  type RunRowState,
} from './model';
import type { BatchCreate, BatchRun } from './useBatchCreate';

/* ---------- Create for, Number of dates and the preview (in the New service form) ---------- */

export function CreateForBlock({
  batch,
  online,
  schedule,
  scheduleName,
  date,
  countId,
}: {
  batch: BatchCreate;
  online: boolean;
  /** The chosen schedule's radio label, e.g. "Sunday Service · 9:00 AM". */
  schedule: string;
  scheduleName: string;
  date: string;
  /** Id of the Number of dates input, the focus target of its error. */
  countId: string;
}) {
  const uid = useId();
  if (batch.modes.length === 0) return null;
  const ctx = { options: batch.options, schedule, scheduleName, date, online };
  const { preview } = batch;
  const summary = preview ? previewSummary(preview) : null;
  return (
    <>
      <fieldset className="v3-field v3-bt">
        <legend className="v3-lab">Create for</legend>
        {(['one', ...batch.modes] as CreateFor[]).map((mode) => (
          <label key={mode} className="v3-pick">
            <input
              type="radio"
              name={`${uid}-for`}
              value={mode}
              checked={batch.mode === mode}
              disabled={mode !== 'one' && !online}
              onChange={() => batch.setMode(mode)}
            />
            <span>
              <span className="v3-pick-t">{OPTION_LABELS[mode]}</span>
              <span className="v3-pick-h">{optionHint(mode, ctx)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {batch.mode === 'upcoming' ? (
        <DatesStepper
          id={countId}
          value={batch.count}
          draft={batch.draft}
          max={batch.max}
          error={batch.countError}
          firstDate={formatShortDate(date)}
          onDraft={batch.setDraft}
          onStep={batch.step}
        />
      ) : null}

      {preview && summary ? (
        <div className="v3-field v3-bt-prev" role="group" aria-labelledby={`${uid}-prev`}>
          <span className="v3-lab" id={`${uid}-prev`}>
            What will be created
          </span>
          <LiveRegion>
            {summary.bold} {summary.muted}
          </LiveRegion>
          {preview.newCount === 0 ? (
            <Note>
              <b>{summary.bold}</b> {summary.muted}
            </Note>
          ) : (
            <p className="v3-med v3-bt-sum">
              <b>{summary.bold}</b>
              {summary.muted ? <span className="v3-muted"> {summary.muted}</span> : null}
            </p>
          )}
          <ul className="v3-blist">
            {preview.rows.map((row) => (
              <BatchListRow key={row.key} row={row} mode={preview.mode} state={row.existingId !== null ? 'has' : 'new'} />
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/** Number of dates: the duration stepper's look with a range, direct entry and a submit-time error. */
function DatesStepper({
  id,
  value,
  draft,
  max,
  error,
  firstDate,
  onDraft,
  onStep,
}: {
  id: string;
  value: number;
  draft: string;
  max: number;
  error: string | null;
  firstDate: string;
  onDraft: (text: string) => void;
  onStep: (delta: number) => void;
}) {
  return (
    <div className="v3-field v3-bt-n">
      <label className="v3-lab" htmlFor={id}>
        <span>Number of dates</span>
        <span className="v3-hint">Rock has {max} coming up</span>
      </label>
      <div className="v3-stepper">
        <button type="button" aria-label="One date fewer" disabled={value <= 2} onClick={() => onStep(-1)}>
          <MinusIcon aria-hidden="true" className="v3-ic" />
        </button>
        <input
          id={id}
          inputMode="numeric"
          value={draft}
          aria-invalid={error ? true : undefined}
          aria-describedby={cx(error && `${id}-err`, `${id}-first`)}
          onChange={(e) => onDraft(e.target.value)}
        />
        <button type="button" aria-label="One date more" disabled={value >= max} onClick={() => onStep(1)}>
          <PlusIcon aria-hidden="true" className="v3-ic" />
        </button>
      </div>
      {error ? (
        <p className="v3-err" id={`${id}-err`}>
          <ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />
          <span>{error}</span>
        </p>
      ) : null}
      <p className="v3-small v3-muted v3-bt-first" id={`${id}-first`}>
        Counts {firstDate} as the first date.
      </p>
    </div>
  );
}

/* ---------- rows ---------- */

type RowTag = 'new' | 'has' | RunRowState | 'skipped' | 'bare';

const TAGS: Record<RowTag, { icon: ReactNode; text: string; tone: string }> = {
  new: { icon: <PlusIcon aria-hidden="true" className="v3-ic-s" />, text: 'New', tone: '' },
  has: { icon: <DocumentTextIcon aria-hidden="true" className="v3-ic-s" />, text: 'Has a runsheet', tone: 'v3-tag-quiet' },
  wait: { icon: <ClockIcon aria-hidden="true" className="v3-ic-s" />, text: 'Waiting', tone: 'v3-tag-quiet' },
  busy: { icon: <Spinner />, text: 'Creating in Rock', tone: 'v3-tag-quiet' },
  done: { icon: <CheckCircleIcon aria-hidden="true" className="v3-ic-s" />, text: 'Created', tone: 'v3-tag-ok' },
  fail: { icon: <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />, text: 'Not created', tone: 'v3-tag-bad' },
  skip: { icon: <DocumentTextIcon aria-hidden="true" className="v3-ic-s" />, text: 'Has a runsheet', tone: 'v3-tag-quiet' },
  skipped: { icon: <DocumentTextIcon aria-hidden="true" className="v3-ic-s" />, text: 'Skipped', tone: 'v3-tag-quiet' },
  bare: { icon: <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />, text: 'Created without template', tone: 'v3-tag-warn' },
};

function BatchListRow({
  row,
  mode,
  state,
  onOpen,
}: {
  row: Pick<RunRow, 'date' | 'time'>;
  mode: BatchMode;
  state: RowTag;
  onOpen?: () => void;
}) {
  const { bold, rest } = rowLabel(row, mode);
  const tag = TAGS[state];
  const muted = state === 'has' || state === 'skip' || state === 'skipped';
  const tagEl = (
    <span className={cx('v3-tag', tag.tone)}>
      {tag.icon}
      <span>{tag.text}</span>
    </span>
  );
  const label = (
    <span className={cx('v3-bl-t', muted && 'v3-muted')}>
      {onOpen ? <span className="v3-vh">Open </span> : null}
      <b>{bold}</b> · {rest}
    </span>
  );
  if (onOpen) {
    return (
      <li>
        <button type="button" className="v3-bl-go" onClick={onOpen}>
          {label}
          <span className="v3-bl-r">
            {tagEl}
            <ChevronRightIcon aria-hidden="true" className="v3-ic v3-muted" />
          </span>
        </button>
      </li>
    );
  }
  return (
    <li>
      {label}
      {tagEl}
    </li>
  );
}

/* ---------- Creating and result (the sheet's own states) ---------- */

export function batchRunTitle(run: BatchRun): string {
  return run.phase === 'run' ? 'Creating runsheets' : resultTitle(run.rows);
}

export function BatchRunBody({
  run,
  online,
  onOpen,
}: {
  run: BatchRun;
  online: boolean;
  onOpen: (channelId: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const running = run.phase === 'run';

  // Focus moves to the sheet heading when it changes to Creating and to the result. While
  // creating the sheet cannot be closed, so its close button is taken out.
  useEffect(() => {
    const dialog = ref.current?.closest('[role="dialog"]');
    const heading = dialog?.querySelector<HTMLElement>('h2');
    const closeButton = dialog?.querySelector<HTMLButtonElement>('.v3-sheet-h > button');
    if (closeButton) closeButton.hidden = running;
    if (dialog) dialog.setAttribute('aria-busy', String(running));
    // After the dialog's own open focus, which runs after this child effect.
    const frame = requestAnimationFrame(() => {
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
      if (closeButton) closeButton.hidden = false;
      dialog?.removeAttribute('aria-busy');
    };
  }, [running]);

  const note = running ? null : failureNote(run.rows);
  const body = running ? null : resultBody(run.rows, run.fromTemplate);
  const warn = running ? null : startNote(run.rows, run.fromTemplate);
  const { done, skip, fail } = runCounts(run.rows);

  return (
    <div ref={ref} className={cx('v3-bt-run', running && 'v3-bt-running')}>
      {running ? (
        <p className="v3-med">
          <b role="status">{progressLabel(run.k, run.total)}.</b> <span className="v3-muted">{KEEP_OPEN}</span>
        </p>
      ) : null}
      {note ? (
        <div role="alert" className="v3-bt-alert">
          <Note tone="bad" icon={<ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />}>
            <b className="v3-ns-alert-t">{note.title}</b>
            <span>{note.body}</span>
          </Note>
        </div>
      ) : null}
      {warn ? (
        <div role="status" className="v3-bt-alert">
          <Note tone="warn">
            <b className="v3-ns-alert-t">{warn.title}</b>
            <span>{warn.body}</span>
          </Note>
        </div>
      ) : null}
      {body ? (
        <p className="v3-med">
          {body.text}
          {body.muted ? <span className="v3-muted"> {body.muted}</span> : null}
        </p>
      ) : null}
      <ul className="v3-blist">
        {run.rows.map((row) => {
          const openable = !running && row.channelId !== null && (row.state === 'done' || row.state === 'skip');
          const state: RowTag =
            !running && row.state === 'skip'
              ? 'skipped'
              : run.fromTemplate && row.state === 'done' && row.startApplied === false
                ? 'bare'
                : row.state;
          return (
            <BatchListRow
              key={row.key}
              row={row}
              mode={run.mode}
              state={state}
              onOpen={openable ? () => onOpen(row.channelId as number) : undefined}
            />
          );
        })}
      </ul>
      {!running && done + skip > 0 ? <p className="v3-small v3-muted v3-bt-after">{OPEN_ONE}</p> : null}
      {!running && fail > 0 && !online ? <p className="v3-small v3-muted v3-bt-after">{RETRY_OFFLINE}</p> : null}
    </div>
  );
}

export function BatchRunFooter({
  run,
  online,
  onDone,
  onRetry,
}: {
  run: BatchRun;
  online: boolean;
  onDone: () => void;
  onRetry: () => void;
}) {
  if (run.phase === 'run') {
    const label = progressLabel(run.k, run.total);
    return (
      <Button variant="primary" busy busyLabel={label} disabled>
        {label}
      </Button>
    );
  }
  const { fail } = runCounts(run.rows);
  if (fail === 0) {
    return (
      <Button variant="primary" onClick={onDone}>
        Done
      </Button>
    );
  }
  return (
    <>
      <Button onClick={onDone}>Done</Button>
      <Button variant="primary" icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />} disabled={!online} onClick={onRetry}>
        Try again ({fail})
      </Button>
    </>
  );
}
