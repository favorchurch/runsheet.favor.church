'use client';

import { CheckIcon, ExclamationTriangleIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import { Dot, Spinner } from '@/v3/ui';
import type { FieldMark, SyncSummary } from './fieldSync';

/** "9:46 AM" in the viewer's clock. */
export function formatSavedTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/**
 * The planner's header chip (SPEC sync table): "Saved · 9:46 AM", "Saving", "1 not saved · Retry",
 * "1 to review" or "Offline · 3 waiting". Always an icon and words, never colour alone.
 */
export function SyncChip({ summary, savedAt, onRetry }: { summary: SyncSummary; savedAt?: string; onRetry: () => void }) {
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
