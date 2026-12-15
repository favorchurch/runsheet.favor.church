'use client';

import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { forwardRef, useId, type ReactNode } from 'react';
import { Button } from './Button';
import { cx } from './cx';
import { Dot, Tag } from './Status';

export type RowSyncState = 'saving' | 'local' | 'notSaved';

const ROW_SYNC: Record<RowSyncState, { label: string; tone: 'quiet' | 'warn' | 'bad' }> = {
  saving: { label: 'Saving', tone: 'quiet' },
  local: { label: 'Saved on this device, not synced', tone: 'warn' },
  notSaved: { label: 'Not saved', tone: 'bad' },
};

export interface ActivityRowProps {
  start: string;
  duration: string;
  title: ReactNode;
  people?: ReactNode;
  /** One of: songs, detail preview or the selected team's note. */
  sub?: ReactNode;
  /** Orange change line, e.g. "Changed 29 min ago: Detail updated". */
  change?: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  sync?: RowSyncState;
  /** Team view with nothing for this team: muted, regular weight, shorter row. */
  quiet?: boolean;
  /** Runsheet tab: planned time has passed. */
  past?: boolean;
  /**
   * Accepted so existing callers compile, and ignored: the orange row tint for a remote change was
   * removed (SPEC 14.20 S2). The dot, the change line and the toast say it instead.
   */
  flash?: boolean;
  children?: ReactNode;
}

/**
 * Activity row (SPEC section 7): hover sunk, ring on the row, "Saving" and "Not saved" marks,
 * expanded state turns the chevron. The header is one button with aria-expanded.
 */
export const ActivityRow = forwardRef<HTMLButtonElement, ActivityRowProps>(function ActivityRow(
  { start, duration, title, people, sub, change, expanded, onToggle, sync, quiet, past, children },
  ref,
) {
  const bodyId = useId();
  const syncInfo = sync ? ROW_SYNC[sync] : null;
  return (
    <li
      className={cx('v3-act', quiet && 'v3-act-quiet', past && 'v3-act-past')}
      data-open={expanded}
    >
      <button
        ref={ref}
        type="button"
        className="v3-act-h"
        aria-expanded={expanded}
        aria-controls={expanded && children ? bodyId : undefined}
        onClick={onToggle}
      >
        <span className="v3-act-time">
          <span className="v3-act-start">{start}</span>
          <span className="v3-act-dur">{duration}</span>
        </span>
        <span>
          <span className="v3-act-title">
            {change ? <Dot /> : null}
            {sync === 'saving' ? <Dot hollow /> : null}
            <span>{title}</span>
          </span>
          {people ? <span className="v3-act-ppl">{people}</span> : null}
          {sub ? <span className="v3-act-sub">{sub}</span> : null}
          {change ? <span className="v3-act-chg">{change}</span> : null}
          {syncInfo ? (
            <span className="v3-act-state">
              <Tag tone={syncInfo.tone}>{syncInfo.label}</Tag>
            </span>
          ) : null}
        </span>
        <ChevronDownIcon aria-hidden="true" className="v3-ic v3-chev" />
      </button>
      {expanded && children ? (
        <div className="v3-act-b" id={bodyId}>
          {children}
        </div>
      ) : null}
    </li>
  );
});

export type AssignmentState = 'needsResponse' | 'sending' | 'confirmed' | 'declined' | 'failed';

const ASSIGNMENT_TAG: Record<AssignmentState, { label: string; tone: 'ok' | 'warn' | 'bad' | 'quiet' }> = {
  needsResponse: { label: 'Needs response', tone: 'warn' },
  sending: { label: 'Sending to Rock', tone: 'quiet' },
  confirmed: { label: 'Confirmed', tone: 'ok' },
  declined: { label: 'Declined', tone: 'quiet' },
  failed: { label: 'Response not sent', tone: 'bad' },
};

export interface AssignmentRowProps {
  date: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  state: AssignmentState;
  /** Offline: Accept and Decline stay visible but disabled, with this reason. */
  offlineReason?: ReactNode;
  onAccept?: () => void;
  onDecline?: () => void;
  onRetry?: () => void;
}

/**
 * Assignment row (SPEC section 7): offline disables the actions with a reason, "Sending to Rock"
 * locks them, "Response not sent" offers Try again. Nothing reads as confirmed until Rock confirms.
 */
export function AssignmentRow({
  date,
  title,
  meta,
  state,
  offlineReason,
  onAccept,
  onDecline,
  onRetry,
}: AssignmentRowProps) {
  const tag = ASSIGNMENT_TAG[state];
  const showActions = state === 'needsResponse' || state === 'sending' || state === 'failed';
  const sending = state === 'sending';
  const offline = Boolean(offlineReason);
  const reasonId = useId();
  const describedBy = offline ? reasonId : undefined;
  return (
    <li aria-busy={sending || undefined}>
      <div className="v3-row">
        {date}
        <span>
          <span className="v3-row-t">{title}</span>
          {meta ? <span className="v3-row-m">{meta}</span> : null}
        </span>
        <Tag tone={tag.tone}>{tag.label}</Tag>
      </div>
      {showActions ? (
        <div className="v3-row-actions">
          {state === 'failed' && onRetry ? (
            <Button onClick={onRetry} disabled={offline} aria-describedby={describedBy}>
              Try again
            </Button>
          ) : (
            <>
              <Button
                variant="primary"
                busy={sending}
                busyLabel="Sending to Rock"
                disabled={offline}
                aria-describedby={describedBy}
                onClick={onAccept}
              >
                Accept
              </Button>
              <Button disabled={offline || sending} aria-describedby={describedBy} onClick={onDecline}>
                Decline
              </Button>
            </>
          )}
          {offline ? (
            <span id={reasonId} className="v3-reason">
              {offlineReason}
            </span>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** Conflict choice (SPEC section 7): radio filled and sunk when chosen. Use inside role="radiogroup". */
export function ConflictChoice({
  who,
  value,
  checked,
  onChoose,
}: {
  who: ReactNode;
  value: ReactNode;
  checked: boolean;
  onChoose: () => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={checked} className="v3-cf-o" onClick={onChoose}>
      <span className="v3-rd" aria-hidden="true" />
      <span>
        <span className="v3-cf-who">{who}</span>
        <span className="v3-cf-val">{value}</span>
      </span>
    </button>
  );
}
