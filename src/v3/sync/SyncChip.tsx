'use client';

import { CheckIcon, ExclamationTriangleIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import { Dot, Spinner } from '@/v3/ui';
import type { FieldMark, SyncSummary } from './fieldSync';

/** "9:46 AM" in the viewer's clock. */
export function formatSavedTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** A draft that is not stored yet (issue 542). Nothing of it is on the server. */
export type DraftChipState = { kind: 'changed' | 'partly' | 'review'; count: number } | { kind: 'new' } | { kind: 'saving' };

function draftText(draft: DraftChipState): string {
  switch (draft.kind) {
    case 'changed':
    case 'partly':
      return `${draft.count} not saved`;
    case 'review':
      return `${draft.count} to review`;
    case 'new':
      return 'Draft not saved';
    case 'saving':
      return 'Saving';
  }
}

/**
 * The planner's header chip (SPEC sync table): "Saved · 9:46 AM", "Saving", "1 not saved · Retry",
 * "1 to review" or "Offline · 3 waiting". With a draft it says what is not stored: "6 not saved" or
 * "Draft not saved". Always an icon and words, never colour alone.
 */
export function SyncChip({
  summary,
  savedAt,
  onRetry,
  draft,
  onReview,
}: {
  summary: SyncSummary;
  savedAt?: string;
  onRetry: () => void;
  draft?: DraftChipState;
  /** With a draft to review, the chip is the way back into Review. */
  onReview?: () => void;
}) {
  // These come before a draft: offline is why nothing can be saved, and a conflict or a send that can be
  // retried must stay in reach.
  const first = summary.kind === 'offline' || summary.kind === 'conflict' || (summary.kind === 'failed' && summary.retryable > 0);
  if (draft && !first) {
    if (draft.kind === 'review' && onReview) {
      return (
        <button type="button" className="v3-sync v3-sync-warn v3-sync-btn" onClick={onReview} aria-haspopup="dialog">
          <Dot />
          {draftText(draft)}
        </button>
      );
    }
    return (
      <span className={draft.kind === 'saving' ? 'v3-sync' : 'v3-sync v3-sync-warn'} role="status">
        <Dot />
        {draftText(draft)}
      </span>
    );
  }
  switch (summary.kind) {
    case 'offline':
      return (
        <span className="v3-sync v3-sync-warn" role="status">
          <SignalSlashIcon aria-hidden="true" className="v3-ic-s" />
          Offline{summary.waiting > 0 ? ` · ${summary.waiting} waiting` : ''}
        </span>
      );
    case 'conflict':
      return (
        <span className="v3-sync v3-sync-bad" role="status">
          <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />
          {summary.count} to review
        </span>
      );
    case 'failed':
      // Retry only when there is something it can send; a value that fails a check waits for a fix.
      return summary.retryable > 0 ? (
        <button type="button" className="v3-sync v3-sync-bad v3-sync-btn" onClick={onRetry}>
          <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />
          {summary.count} not saved · Retry
        </button>
      ) : (
        <span className="v3-sync v3-sync-bad" role="status">
          <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />
          {summary.count} not saved
        </span>
      );
    case 'saving':
      return (
        <span className="v3-sync" role="status">
          <Spinner />
          Saving
        </span>
      );
    default: {
      const time = summary.at !== null ? formatSavedTime(summary.at) : savedAt;
      return (
        <span className="v3-sync" role="status">
          <CheckIcon aria-hidden="true" className="v3-ic-s" />
          Saved
          {time ? <span className="v3-ws-desk"> · {time}</span> : null}
        </span>
      );
    }
  }
}

/** The note beside a field label: "Saving", "On this device only" or "Not saved". */
export function FieldStatus({ mark }: { mark: FieldMark }) {
  if (mark === 'saving') {
    return (
      <span className="v3-fstate">
        <Spinner />
        Saving
      </span>
    );
  }
  if (mark === 'local') {
    return (
      <span className="v3-fstate v3-fstate-local">
        <Dot hollow />
        On this device only
      </span>
    );
  }
  if (mark === 'notSaved') {
    return (
      <span className="v3-fstate v3-fstate-bad">
        <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />
        Not saved
      </span>
    );
  }
  return null;
}
