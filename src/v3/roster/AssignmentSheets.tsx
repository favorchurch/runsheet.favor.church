'use client';

import { CheckIcon, ExclamationCircleIcon, ListBulletIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button, cx, Dialog, Toast } from '@/v3/ui';
import { uiMotion } from '@/v3/ui/uiMotion';
import { clockLabel, placeLabel, serviceName, sheetDate, shortDate, type MyAssignment, type RosterResponse } from './model';
import { NotSentNote, OfflineReason, StatusTag } from './parts';
import type { AssignmentResponses } from './useAssignmentResponses';
import { REASON_REQUIRED, responseFailureMessage } from './responseMessages';
export { REASON_REQUIRED } from './responseMessages';

export type SheetState =
  | { kind: 'detail'; id: number }
  | {
      kind: 'decline';
      id: number;
      /** decline: from Needs response. cancel: "I can no longer serve" after confirming. */
      response: Extract<RosterResponse, 'decline' | 'cancel'>;
      /** Where Keep assignment goes back to. */
      from: 'detail' | 'row';
      /** Fixtures: open with the reason error showing (M07). */
      showError?: boolean;
    }
  | null;

/** One sideways nudge when Decline is refused (SPEC 14.7): left, right, left, home. */
const NUDGE_PATH = [0, -6, 5, -3, 0];
const NUDGE_MS = 280;

/** The list shakes once. Nothing moves in reduced motion: the message and the focus carry it. */
function nudge(el: HTMLElement | null): void {
  if (!el || typeof el.animate !== 'function' || uiMotion.mode === 'reduced') return;
  el.animate(
    NUDGE_PATH.map((dx) => ({ translate: `${dx}px 0` })),
    { duration: NUDGE_MS, easing: 'ease-out' },
  );
}

export function runsheetHref(channelId: number): string {
  return `/services/${channelId}`;
}

/** Opening, accepting and declining from rows, cards and the sheets, shared by Home and Roster. */
export function useAssignmentActions(responses: AssignmentResponses, initialSheet: SheetState = null) {
  const [sheet, setSheet] = useState<SheetState>(initialSheet);
  const { assignments, send } = responses;

  const openDetail = useCallback((id: number) => setSheet({ kind: 'detail', id }), []);
  const accept = useCallback((id: number) => void send(id, 'accept'), [send]);
  const askDecline = useCallback(
    (id: number, from: 'detail' | 'row' = 'row') => {
      const a = assignments.find((x) => x.attendanceId === id);
      if (!a || a.status === 'declined') return;
      setSheet({
        kind: 'decline',
        id,
        response: a.status === 'confirmed' ? 'cancel' : 'decline',
        from,
      });
    },
    [assignments],
  );
  const retry = useCallback((id: number) => void responses.retry(id), [responses]);
  return { sheet, setSheet, openDetail, accept, askDecline, retry };
}

export type AssignmentActions = ReturnType<typeof useAssignmentActions>;

/** Detail sheet and decline confirmation (M06-M09). */
export function AssignmentSheets({
  responses,
  actions,
  offline,
}: {
  responses: AssignmentResponses;
  actions: AssignmentActions;
  offline: boolean;
}) {
  const { sheet, setSheet } = actions;
  const assignment = sheet ? responses.assignments.find((a) => a.attendanceId === sheet.id) : undefined;
  const close = () => setSheet(null);
  const previousUi = useRef(responses.ui);
  const sheetKey = sheet ? `${sheet.kind}:${sheet.id}` : '';
  const location = useRef({ key: sheetKey, generation: 0 });
  if (location.current.key !== sheetKey) location.current = { key: sheetKey, generation: location.current.generation + 1 };
  const [announcement, setAnnouncement] = useState<{ generation: number; sequence: number; text: string } | null>(null);
  const sequence = useRef(0);
  useEffect(() => {
    const newlyFailed = responses.assignments.filter((a) => {
      const state = responses.ui[a.attendanceId];
      return state?.phase === 'failed' && state !== previousUi.current[a.attendanceId];
    });
    previousUi.current = responses.ui;
    if (newlyFailed.length) {
      setAnnouncement({ generation: location.current.generation, sequence: ++sequence.current, text: newlyFailed.map((a) => {
        const state = responses.ui[a.attendanceId];
        return state?.phase === 'failed' ? `${serviceName(a)}, ${shortDate(a.date)}: ${responseFailureMessage(state)}` : '';
      }).join(' ') });
    } else {
      setAnnouncement(null);
    }
  }, [responses.ui, responses.assignments]);

  const activeAnnouncement = announcement?.generation === location.current.generation ? announcement : null;
  const live = <div className="v3-vh" aria-live="assertive" aria-atomic="true">{activeAnnouncement ? <span key={activeAnnouncement.sequence}>{activeAnnouncement.text}</span> : null}</div>;

  return (
    <>
      {!sheet ? live : null}
      <DetailSheet
        assignment={sheet?.kind === 'detail' ? assignment : undefined}
        live={live}
        responses={responses}
        actions={actions}
        offline={offline}
        onClose={close}
      />
      {sheet?.kind === 'decline' && assignment ? (
        <DeclineSheet
          // A new decline starts with an empty reason.
          key={`${sheet.id}-${sheet.response}`}
          assignment={assignment}
          live={live}
          offline={offline}
          initialError={Boolean(sheet.showError)}
          onKeep={() => setSheet(sheet.from === 'detail' ? { kind: 'detail', id: sheet.id } : null)}
          onClose={close}
          onConfirm={(reasonValueId) => {
            setSheet(sheet.from === 'detail' ? { kind: 'detail', id: sheet.id } : null);
            void responses.send(sheet.id, sheet.response, reasonValueId);
          }}
        />
      ) : null}
      {responses.toast ? <Toast>{responses.toast}</Toast> : null}
    </>
  );
}

function DetailSheet({
  assignment: a,
  live,
  responses,
  actions,
  offline,
  onClose,
}: {
  assignment: MyAssignment | undefined;
  live: React.ReactNode;
  responses: AssignmentResponses;
  actions: AssignmentActions;
  offline: boolean;
  onClose: () => void;
}) {
  const offlineId = useId();
  const ui = a ? responses.ui[a.attendanceId] : undefined;
  const sending = ui?.phase === 'sending';
  const describedBy = offline ? offlineId : undefined;

  let footer = null;
  if (a && sending) {
    footer = (
      <Button busy busyLabel="Sending to Rock" disabled wide>
        Sending to Rock
      </Button>
    );
  } else if (a?.status === 'needs-response') {
    footer = (
      <>
        <Button disabled={offline} aria-describedby={describedBy} onClick={() => actions.askDecline(a.attendanceId, 'detail')}>
          Decline
        </Button>
        <Button
          variant="primary"
          icon={<CheckIcon aria-hidden="true" className="v3-ic" />}
          disabled={offline}
          aria-describedby={describedBy}
          onClick={() => actions.accept(a.attendanceId)}
        >
          Accept
        </Button>
      </>
    );
  } else if (a?.status === 'confirmed') {
    footer = (
      <Button
        variant="quiet"
        disabled={offline}
        aria-describedby={describedBy}
        onClick={() => actions.askDecline(a.attendanceId, 'detail')}
      >
        I can no longer serve
      </Button>
    );
  } else if (a?.status === 'declined') {
    footer = (
      <Button disabled={offline} aria-describedby={describedBy} onClick={() => actions.accept(a.attendanceId)}>
        Accept instead
      </Button>
    );
  }

  const time = a ? clockLabel(a.startTime) : '';
  const call = a ? clockLabel(a.callTime) : '';
  const place = a ? placeLabel(a) : '';

  return (
    <Dialog open={Boolean(a)} onClose={onClose} title={a ? serviceName(a) : ''} footer={footer}>
      {live}
      {a ? (
        <>
          <div className="v3-asg-sheet-k">
            <b>
              {sheetDate(a.date)}
              {time ? ` · ${time}` : ''}
            </b>
            <StatusTag status={a.status} sending={sending} />
          </div>
          <dl className="v3-facts">
            <dt>Role</dt>
            <dd>{a.role}</dd>
            <dt>Team</dt>
            <dd>{a.team}</dd>
            {call ? (
              <>
                <dt>Call time</dt>
                <dd>{call}</dd>
              </>
            ) : null}
            {place ? (
              <>
                <dt>Where</dt>
                <dd>{place}</dd>
              </>
            ) : null}
          </dl>
          {ui?.phase === 'failed' ? (
            <NotSentNote ui={ui} announce={false} disabled={offline} describedBy={describedBy} onRetry={() => actions.retry(a.attendanceId)} />
          ) : null}
          {offline ? <OfflineReason id={offlineId} className="v3-asg-gap" /> : null}
          {a.runsheet ? (
            <Link className="v3-btn v3-btn-wide v3-asg-gap" href={runsheetHref(a.runsheet.channelId)}>
              <ListBulletIcon aria-hidden="true" className="v3-ic" />
              Open runsheet
            </Link>
          ) : (
            <p className="v3-asg-small v3-asg-gap">No runsheet has been created for this service.</p>
          )}
          {ui?.phase !== 'failed' ? <p className="v3-asg-small v3-asg-gap">Your response is saved to the Rock roster. Your team leader sees it there.</p> : null}
        </>
      ) : null}
    </Dialog>
  );
}

function DeclineSheet({
  assignment: a,
  live,
  offline,
  initialError,
  onKeep,
  onClose,
  onConfirm,
}: {
  assignment: MyAssignment;
  live: React.ReactNode;
  offline: boolean;
  initialError: boolean;
  onKeep: () => void;
  onClose: () => void;
  onConfirm: (reasonValueId: number | null) => void;
}) {
  const [reason, setReason] = useState('');
  const [showError, setShowError] = useState(initialError);
  const needsReason = a.requiresDeclineReason;
  const missing = needsReason && reason === '';
  const time = clockLabel(a.startTime);
  const offlineId = useId();
  const errorId = useId();
  const reasonName = useId();
  const reasonsRef = useRef<HTMLFieldSetElement>(null);
  const firstReasonRef = useRef<HTMLInputElement>(null);
  const invalid = showError && missing;

  const confirm = () => {
    if (offline) return;
    if (missing) {
      // Refused: the message shows, the list nudges once and focus goes to the first reason.
      setShowError(true);
      nudge(reasonsRef.current);
      firstReasonRef.current?.focus();
      return;
    }
    onConfirm(needsReason ? Number(reason) : null);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Decline this assignment?"
      footer={
        <>
          <Button onClick={onKeep}>Keep assignment</Button>
          <Button variant="danger" disabled={offline} aria-describedby={offline ? offlineId : undefined} onClick={confirm}>
            Decline
          </Button>
        </>
      }
    >
      {live}
      <p className="v3-asg-lead">
        {a.role}, {serviceName(a)}, {shortDate(a.date)}
        {time ? ` ${time}` : ''}.
      </p>
      <p className="v3-asg-muted v3-asg-gap-s">
        Your team leader is told through Rock so they can find someone else. You can accept again later if the spot is still open.
      </p>
      {offline ? <OfflineReason id={offlineId} className="v3-asg-gap" /> : null}
      {needsReason ? (
        <>
          <fieldset
            ref={reasonsRef}
            className={cx('v3-field v3-reasons v3-asg-gap', invalid && 'v3-reasons-err')}
            role="radiogroup"
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
          >
            <legend>
              <span className="v3-lab">
                <span>Reason</span>
                <span className="v3-hint">Asked by this team in Rock</span>
              </span>
            </legend>
            {a.declineReasons.map((r, index) => (
              <label key={r.id} className="v3-pick">
                <input
                  ref={index === 0 ? firstReasonRef : undefined}
                  type="radio"
                  name={reasonName}
                  value={String(r.id)}
                  checked={reason === String(r.id)}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setShowError(false);
                  }}
                />
                <span>{r.label}</span>
              </label>
            ))}
          </fieldset>
          {invalid ? (
            <p className="v3-err" id={errorId} role="alert">
              <ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />
              <span>{REASON_REQUIRED}</span>
            </p>
          ) : null}
        </>
      ) : null}
    </Dialog>
  );
}
