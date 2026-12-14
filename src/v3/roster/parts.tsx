'use client';

import {
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  QuestionMarkCircleIcon,
  SignalSlashIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import { Button, cx, DateTile, Tag } from '@/v3/ui';
import {
  dateParts,
  longDate,
  roleLine,
  serviceTitle,
  STATUS_WORD,
  type AssignmentStatus,
  type MyAssignment,
  type ResponseUi,
} from './model';

export const OFFLINE_REASON = 'You can respond when you are back online. Rock has to confirm every response.';

/** Date tile; today's reads "Today" in the accent text colour. */
export function AssignmentDate({ date, today }: { date: string; today: string }) {
  const p = dateParts(date, today);
  return (
    <span className={cx('v3-asg-dt', p.isToday && 'v3-asg-today')}>
      <DateTile
        weekday={p.isToday ? 'Today' : p.weekdayShort}
        day={p.day}
        month={p.monthShort}
        label={p.isToday ? `Today, ${longDate(date)}` : longDate(date)}
      />
    </span>
  );
}

const STATUS_ICON: Record<AssignmentStatus, typeof CheckCircleIcon> = {
  confirmed: CheckCircleIcon,
  'needs-response': QuestionMarkCircleIcon,
  declined: XCircleIcon,
};
const STATUS_TONE = { confirmed: 'ok', 'needs-response': 'warn', declined: 'quiet' } as const;

/** Status tag, icon plus word. While a response is in flight it reads "Sending to Rock". */
export function StatusTag({ status, sending = false }: { status: AssignmentStatus; sending?: boolean }) {
  if (sending) {
    return (
      <Tag tone="quiet" icon={<ArrowPathIcon aria-hidden="true" className="v3-ic-s v3-spin" />}>
        Sending to Rock
      </Tag>
    );
  }
  const Icon = STATUS_ICON[status];
  return (
    <Tag tone={STATUS_TONE[status]} icon={<Icon aria-hidden="true" className="v3-ic-s" />}>
      {STATUS_WORD[status]}
    </Tag>
  );
}

export function NotSentTag() {
  return (
    <Tag tone="bad" icon={<ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />}>
      Response not sent
    </Tag>
  );
}

/** "Your response was not sent." with the status it kept and Try again (M09). */
export function NotSentNote({
  status,
  onRetry,
  disabled,
  describedBy,
}: {
  status: AssignmentStatus;
  onRetry: () => void;
  disabled?: boolean;
  describedBy?: string;
}) {
  const kept = status === 'needs-response' ? 'still needs a response' : 'shows your earlier answer';
  return (
    <div className="v3-note v3-note-bad v3-asg-note" role="alert">
      <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
      <div>
        <b>Your response was not sent.</b> Rock did not confirm it, so this assignment {kept}.{' '}
        <button
          type="button"
          className="v3-asg-retry"
          onClick={onRetry}
          disabled={disabled}
          aria-describedby={describedBy}
        >
          Try again
        </button>
      </div>
    </div>
  );
}

/** Why Accept and Decline are disabled while offline (M10). */
export function OfflineReason({ id, className }: { id: string; className?: string }) {
  return (
    <p id={id} className={cx('v3-asg-offline', className)}>
      <SignalSlashIcon aria-hidden="true" className="v3-ic-s" />
      <span>{OFFLINE_REASON}</span>
    </p>
  );
}

export interface AssignmentItemProps {
  assignment: MyAssignment;
  today: string;
  ui?: ResponseUi;
  /** Id of the visible offline reason; set only while offline. */
  offlineReasonId?: string;
  /** Show Accept and Decline (or Try again) under the row. Off for "Coming up". */
  withActions?: boolean;
  onOpen: (attendanceId: number) => void;
  onAccept: (attendanceId: number) => void;
  onDecline: (attendanceId: number) => void;
  onRetry: (attendanceId: number) => void;
}

/**
 * Assignment row (SPEC section 7): the row opens the detail sheet; a row that needs a response
 * carries Accept and Decline, locked while sending, disabled offline, and Try again after a failed send.
 */
export function AssignmentItem({
  assignment: a,
  today,
  ui,
  offlineReasonId,
  withActions = true,
  onOpen,
  onAccept,
  onDecline,
  onRetry,
}: AssignmentItemProps) {
  const sending = ui?.phase === 'sending';
  const failed = ui?.phase === 'failed';
  const actions = withActions && (a.status === 'needs-response' || sending || failed);
  const offline = Boolean(offlineReasonId);

  let buttons: ReactNode = null;
  if (actions && failed) {
    buttons = (
      <Button onClick={() => onRetry(a.attendanceId)} disabled={offline} aria-describedby={offlineReasonId}>
        Try again
      </Button>
    );
  } else if (actions) {
    buttons = (
      <>
        <Button
          busy={sending && ui.response === 'accept'}
          busyLabel="Sending to Rock"
          disabled={offline || (sending && ui.response !== 'accept')}
          aria-describedby={offlineReasonId}
          onClick={() => onAccept(a.attendanceId)}
        >
          Accept
        </Button>
        <Button
          busy={sending && ui.response !== 'accept'}
          busyLabel="Sending to Rock"
          disabled={offline || (sending && ui.response === 'accept')}
          aria-describedby={offlineReasonId}
          onClick={() => onDecline(a.attendanceId)}
        >
          Decline
        </Button>
      </>
    );
  }

  return (
    <li className="v3-asg" aria-busy={sending || undefined}>
      <button
        type="button"
        className={cx('v3-row v3-asg-row', actions && 'v3-asg-has-actions')}
        aria-haspopup="dialog"
        onClick={() => onOpen(a.attendanceId)}
      >
        <AssignmentDate date={a.date} today={today} />
        <span className="v3-asg-body">
          <span className="v3-row-t">{serviceTitle(a)}</span>
          <span className="v3-row-m">{roleLine(a)}</span>
          {actions ? (
            <span className="v3-asg-tags">
              <StatusTag status={a.status} sending={sending} />
              {failed ? <NotSentTag /> : null}
            </span>
          ) : null}
        </span>
        {actions ? <span aria-hidden="true" /> : <StatusTag status={a.status} sending={sending} />}
      </button>
      {buttons ? <div className="v3-asg-actions">{buttons}</div> : null}
    </li>
  );
}
