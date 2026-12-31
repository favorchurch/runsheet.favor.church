'use client';

import {
  ArrowPathIcon,
  CheckCircleIcon,
  CheckIcon,
  ExclamationTriangleIcon,
  QuestionMarkCircleIcon,
  SignalSlashIcon,
  XCircleIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { ACCEPT_WIDTH, DECLINE_WIDTH } from '@/v3/motion';
import { Button, cx, DateTile, Tag } from '@/v3/ui';
import { uiMotion } from '@/v3/ui/uiMotion';
import {
  dateParts,
  longDate,
  roleLine,
  serviceName,
  serviceTitle,
  STATUS_WORD,
  type AssignmentStatus,
  type MyAssignment,
  type ResponseUi,
} from './model';
import { canRetry, REFUSED_TAG, responseFailureMessage, UNCONFIRMED_TAG } from './responseMessages';
import { useSwipeHost } from './swipeHost';
import { useAssignmentSwipe, type SwipeSide } from './useAssignmentSwipe';

/** The confirmed check springs in from this scale. */
const CHECK_SCALE_FROM = 0.7;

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
const STATUS_TONE = {
  confirmed: 'ok',
  'needs-response': 'warn',
  declined: 'quiet',
} as const;

/**
 * Busy label of a row's Accept and Decline: "Sending to Rock", or "Sending" in a narrow row (the swap is
 * in roster.css). The button keeps one accessible name either way.
 */
const SENDING_NAME = 'Sending to Rock';
export const SENDING_BUTTON_LABEL = (
  <>
    <span className="v3-busy-long">Sending to Rock</span>
    <span className="v3-busy-short" aria-hidden="true">
      Sending
    </span>
  </>
);

/**
 * Status tag, icon plus word. While a response is in flight it reads "Sending to Rock", or just
 * "Sending" in a narrow row so the row keeps its height (the swap is in roster.css). When Rock
 * confirms, the check springs in (SPEC 14.7).
 */
export function StatusTag({
  status,
  sending = false,
  springIn = false,
}: {
  status: AssignmentStatus;
  sending?: boolean;
  /** This tag appeared because Rock just confirmed (a row moves its tag when the buttons go). */
  springIn?: boolean;
}) {
  const iconRef = useRef<SVGSVGElement>(null);
  const before = useRef<AssignmentStatus | null>(null);
  useLayoutEffect(() => {
    const first = before.current === null;
    const was = before.current ?? status;
    before.current = status;
    if (status === 'confirmed' && (first ? springIn : was !== 'confirmed')) {
      uiMotion.animate(iconRef.current, [{ scale: CHECK_SCALE_FROM }, { scale: 1 }], 'spatialFast');
    }
  }, [status]);

  if (sending) {
    return (
      <Tag tone="quiet" icon={<ArrowPathIcon aria-hidden="true" className="v3-ic-s v3-spin" />}>
        <span className="v3-sending-long">Sending to Rock</span>
        <span className="v3-sending-short" aria-hidden="true">
          Sending
        </span>
      </Tag>
    );
  }
  const Icon = STATUS_ICON[status];
  return (
    <Tag tone={STATUS_TONE[status]} icon={<Icon ref={iconRef} aria-hidden="true" className="v3-ic-s" />}>
      {STATUS_WORD[status]}
    </Tag>
  );
}

export function NotSentTag({ ui }: { ui: Extract<ResponseUi, { phase: 'failed' }> }) {
  return (
    <Tag tone="bad" icon={<ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />}>
      {ui.failureKind === 'refused' ? REFUSED_TAG : UNCONFIRMED_TAG}
    </Tag>
  );
}

/** Failure guidance and, when useful, a retry action. */
export function NotSentNote({
  ui,
  onRetry,
  disabled,
  describedBy,
  announce = true,
}: {
  ui: Extract<ResponseUi, { phase: 'failed' }>;
  onRetry: () => void;
  disabled?: boolean;
  describedBy?: string;
  announce?: boolean;
}) {
  return (
    <div className="v3-note v3-note-bad v3-asg-note" role={announce ? 'alert' : undefined}>
      <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
      <div>
        {responseFailureMessage(ui)}{' '}
        {canRetry(ui) ? (
          <button type="button" className="v3-asg-retry" onClick={onRetry} disabled={disabled} aria-describedby={describedBy}>
            Try again
          </button>
        ) : null}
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
  announceFailure?: boolean;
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

/** The action widths as custom properties, so the stylesheet and the gesture read one number. */
const SWIPE_VARS = {
  '--asg-accept': `${ACCEPT_WIDTH}px`,
  '--asg-decline': `${DECLINE_WIDTH}px`,
} as CSSProperties;

function SwipeTrack({
  side,
  assignment: a,
  open,
  armed,
  offline,
  onActivate,
}: {
  side: SwipeSide;
  assignment: MyAssignment;
  open: boolean;
  armed: boolean;
  offline: boolean;
  onActivate: (side: SwipeSide) => void;
}) {
  const accept = side === 'accept';
  const trackClass = cx('v3-asg-trk', accept ? 'v3-asg-trk-l' : 'v3-asg-trk-r');
  if (offline) {
    const label = <span key="word">Offline</span>;
    const icon = <SignalSlashIcon key="icon" aria-hidden="true" className="v3-ic" />;
    return (
      <div className={trackClass} aria-hidden="true">
        <span className="v3-asg-sw-a v3-asg-sw-off">{accept ? [icon, label] : [label, icon]}</span>
      </div>
    );
  }
  const word = accept ? 'Accept' : 'Decline';
  const label = <span key="word">{armed ? `Release to ${word.toLowerCase()}` : word}</span>;
  const Icon = accept ? CheckIcon : XMarkIcon;
  const icon = <Icon key="icon" aria-hidden="true" className="v3-ic" />;
  return (
    <div className={trackClass} inert={!open} aria-hidden={open ? undefined : true}>
      <button
        type="button"
        className={cx('v3-asg-sw-a', accept ? 'v3-asg-sw-ok' : 'v3-asg-sw-no')}
        aria-label={`${word} ${serviceName(a)}, ${longDate(a.date)}`}
        onClick={() => onActivate(side)}
      >
        {accept ? [icon, label] : [label, icon]}
      </button>
    </div>
  );
}

/**
 * Assignment row (SPEC section 7): the row opens the detail sheet; a row that needs a response
 * carries Accept and Decline, locked while sending, disabled offline, and Try again after a failed send.
 * On a touch screen the same row swipes (SPEC 14.7): right accepts, left asks to decline. The
 * buttons stay and use the same paths.
 */
export function AssignmentItem({
  assignment: a,
  announceFailure = true,
  today,
  ui,
  offlineReasonId,
  withActions = true,
  onOpen,
  onAccept,
  onDecline,
  onRetry,
}: AssignmentItemProps) {
  const host = useSwipeHost();
  const sending = ui?.phase === 'sending';
  const failed = ui?.phase === 'failed';
  // The row's tag moves to the right once the buttons are gone, so the row says when it was Rock that just confirmed.
  const was = useRef(a.status);
  const justConfirmed = a.status === 'confirmed' && was.current !== 'confirmed';
  useEffect(() => {
    was.current = a.status;
  }, [a.status]);
  const actions = withActions && a.status === 'needs-response';
  const offline = Boolean(offlineReasonId);
  // Eligible rows: a personal assignment that needs a response and is not already sending.
  const eligible = host !== null && withActions && a.status === 'needs-response' && !sending;
  const swipe = useAssignmentSwipe({
    id: a.attendanceId,
    host,
    enabled: eligible,
    offline,
    onAccept: () => onAccept(a.attendanceId),
    onDecline: () => onDecline(a.attendanceId),
  });

  let buttons: ReactNode = null;
  if (actions) {
    buttons = (
      <>
        <Button
          busy={sending && ui.response === 'accept'}
          busyLabel={SENDING_BUTTON_LABEL}
          aria-label={sending && ui.response === 'accept' ? SENDING_NAME : undefined}
          disabled={offline || (sending && ui.response !== 'accept')}
          aria-describedby={offlineReasonId}
          onClick={() => onAccept(a.attendanceId)}
        >
          Accept
        </Button>
        <Button
          busy={sending && ui.response !== 'accept'}
          busyLabel={SENDING_BUTTON_LABEL}
          aria-label={sending && ui.response !== 'accept' ? SENDING_NAME : undefined}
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
      <div ref={swipe.boxRef} className="v3-asg-sw" data-armed={swipe.armed ?? undefined} style={SWIPE_VARS}>
        {eligible
          ? (['accept', 'decline'] as const).map((side) => (
              <SwipeTrack
                key={side}
                side={side}
                assignment={a}
                open={swipe.open === side}
                armed={swipe.armed === side}
                offline={offline}
                onActivate={swipe.activate}
              />
            ))
          : null}
        <div
          ref={swipe.slideRef}
          className="v3-asg-slide"
          data-swipe={eligible ? 'true' : undefined}
          {...(eligible ? swipe.handlers : undefined)}
        >
          <button
            ref={swipe.rowButtonRef}
            type="button"
            className={cx('v3-row v3-asg-row', actions && 'v3-asg-has-actions', a.status === 'declined' && !sending && 'v3-declined')}
            aria-haspopup="dialog"
            onClick={() => onOpen(a.attendanceId)}
          >
            <AssignmentDate date={a.date} today={today} />
            <span className="v3-asg-body">
              <span className="v3-row-t">{serviceTitle(a)}</span>
              <span className="v3-row-m">{roleLine(a)}</span>
              {actions || failed ? (
                <span className="v3-asg-tags">
                  <StatusTag status={a.status} sending={sending} />
                  {failed ? <NotSentTag ui={ui} /> : null}
                </span>
              ) : null}
            </span>
            {actions || failed ? <span aria-hidden="true" /> : <StatusTag status={a.status} sending={sending} springIn={justConfirmed} />}
          </button>
          {buttons ? <div className="v3-asg-actions">{buttons}</div> : null}
        </div>
      </div>
      {ui?.phase === 'failed' ? <NotSentNote ui={ui} announce={announceFailure} onRetry={() => onRetry(a.attendanceId)} disabled={offline} describedBy={offlineReasonId} /> : null}
    </li>
  );
}
