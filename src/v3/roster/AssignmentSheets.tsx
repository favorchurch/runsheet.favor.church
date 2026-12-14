'use client';

import { CheckIcon, ListBulletIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useCallback, useId, useState } from 'react';
import { Button, Dialog, Select } from '@/v3/ui';
import {
  clockLabel,
  placeLabel,
  serviceName,
  sheetDate,
  shortDate,
  type MyAssignment,
  type RosterResponse,
} from './model';
import { NotSentNote, OfflineReason, StatusTag } from './parts';
import type { AssignmentResponses } from './useAssignmentResponses';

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

export const REASON_REQUIRED = 'Choose a reason to decline.';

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
      setSheet({ kind: 'decline', id, response: a.status === 'confirmed' ? 'cancel' : 'decline', from });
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

  return (
    <>
      <DetailSheet
        assignment={sheet?.kind === 'detail' ? assignment : undefined}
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
    </>
  );
}

function DetailSheet({
  assignment: a,
  responses,
  actions,
  offline,
  onClose,
}: {
  assignment: MyAssignment | undefined;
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
            <NotSentNote
              status={a.status}
              disabled={offline}
              describedBy={describedBy}
              onRetry={() => actions.retry(a.attendanceId)}
            />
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
          <p className="v3-asg-small v3-asg-gap">Your response is saved to the Rock roster. Your team leader sees it there.</p>
        </>
      ) : null}
    </Dialog>
  );
}

function DeclineSheet({
  assignment: a,
  offline,
  initialError,
  onKeep,
  onClose,
  onConfirm,
}: {
  assignment: MyAssignment;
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

  const confirm = () => {
    if (offline) return;
    if (missing) {
      setShowError(true);
      return;
    }
    onConfirm(needsReason ? Number(reason) : null);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Decline this assignment?"
      closeOnScrim={false}
      footer={
        <>
          <Button onClick={onKeep}>Keep assignment</Button>
          <Button
            variant="danger"
            disabled={offline}
            aria-describedby={offline ? offlineId : undefined}
            onClick={confirm}
          >
            Decline
          </Button>
        </>
      }
    >
      <p className="v3-asg-lead">
        {a.role}, {serviceName(a)}, {shortDate(a.date)}
        {time ? ` ${time}` : ''}.
      </p>
      <p className="v3-asg-muted v3-asg-gap-s">
        Your team leader is told through Rock so they can find someone else. You can accept again later if the
        spot is still open.
      </p>
      {offline ? <OfflineReason id={offlineId} className="v3-asg-gap" /> : null}
      {needsReason ? (
        <Select
          className="v3-asg-gap"
          label="Reason"
          hint="Asked by this team in Rock"
          value={reason}
          error={showError && missing ? REASON_REQUIRED : undefined}
          onChange={(event) => {
            setReason(event.target.value);
            if (event.target.value) setShowError(false);
          }}
        >
          <option value="">Choose a reason</option>
          {a.declineReasons.map((r) => (
            <option key={r.id} value={String(r.id)}>
              {r.label}
            </option>
          ))}
        </Select>
      ) : null}
    </Dialog>
  );
}

