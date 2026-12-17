'use client';

import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import { assignment, FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from './fixtureData';
import type { ResponseUi } from './model';
import { CHANGED_MESSAGE, PAST_SERVICE_MESSAGE } from './responseMessages';
import { RosterScreen, type RosterScreenProps } from './RosterScreen';
import './roster.css';

export const VOLUNTEER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };

function Roster(props: Partial<RosterScreenProps>) {
  return (
    <AppShell user={VOLUNTEER} rosterCount={3} current="roster">
      <RosterScreen
        today={FIXTURE_TODAY}
        data={{ state: 'ready', assignments: volunteerAssignments() }}
        respond={fixtureRespond}
        loadedAt={FIXTURE_LOADED_AT}
        online
        {...props}
      />
    </AppShell>
  );
}

/** M05 / D03 / T05: the roster, December 2026. */
export function RosterDefault() {
  return <Roster />;
}

/** M06: detail sheet for an assignment that needs a response, with its runsheet. */
export function RosterAssignmentPending() {
  return <Roster initial={{ sheet: { kind: 'detail', id: 104 } }} />;
}

/** M07: decline confirmation for a team that asks for a reason, submitted without one. */
export function RosterDeclineReasonError() {
  return <Roster initial={{ sheet: { kind: 'decline', id: 104, response: 'decline', from: 'detail', showError: true } }} />;
}

/** M08: Accept sent from the detail sheet; Rock has not answered yet. No runsheet exists. */
export function RosterResponseSending() {
  return (
    <Roster
      initial={{
        sheet: { kind: 'detail', id: 102 },
        ui: { 102: { phase: 'sending', response: 'accept', reasonValueId: null } },
      }}
    />
  );
}

/** M09: Rock refused; the assignment keeps Needs response without a retry. */
export function RosterResponseFailed() {
  return (
    <Roster
      initial={{
        sheet: { kind: 'detail', id: 102 },
        ui: { 102: { phase: 'failed', response: 'accept', reasonValueId: null, error: '', failureKind: 'refused' } },
      }}
    />
  );
}

/** M11: Declined on Fri 18 Dec matches nothing; the clear action shows everything again. */
export function RosterFilterEmpty() {
  return <Roster initial={{ filter: { status: 'declined', day: '2026-12-18' } }} />;
}

/** Roster while offline: Accept and Decline disabled with the reason. */
export function RosterOffline() {
  return <Roster online={false} />;
}

/** Roster with no assignments. */
export function RosterEmpty() {
  return <Roster data={{ state: 'ready', assignments: [] }} />;
}

/** Roster when Rock could not be read. */
export function RosterError() {
  return <Roster data={{ state: 'error' }} onReload={() => undefined} />;
}

export function RosterResponseRetryable() {
  return <Roster initial={{ sheet: { kind: 'detail', id: 102 }, ui: { 102: { phase: 'failed', response: 'accept', reasonValueId: null, error: '', failureKind: 'temporary' } } }} />;
}

const REFUSED_DECLINE: ResponseUi = { phase: 'failed', response: 'decline', reasonValueId: null, error: '', failureKind: 'refused' };
const UNKNOWN_FAILURE: ResponseUi = { phase: 'failed', response: 'accept', reasonValueId: null, error: '' };

/** These fixtures share the same actual row and sheet states, with made-up assignments. */
export function RosterDeclineRefused() {
  return <Roster initial={{ sheet: { kind: 'detail', id: 102 }, ui: { 102: REFUSED_DECLINE } }} />;
}
export function RosterDeclineRefusedRow() {
  return <Roster initial={{ filter: { status: 'all', day: '2026-12-18' }, ui: { 102: REFUSED_DECLINE } }} />;
}
export function RosterUnknownFailure() {
  return <Roster initial={{ sheet: { kind: 'detail', id: 102 }, ui: { 102: UNKNOWN_FAILURE } }} />;
}
export function RosterUnknownFailureRow() {
  return <Roster initial={{ filter: { status: 'all', day: '2026-12-18' }, ui: { 102: UNKNOWN_FAILURE } }} />;
}
export function RosterSameDayFailure() {
  const assignments = volunteerAssignments();
  const other = assignment({ attendanceId: 109, date: '2026-12-18', service: 'Evening Rehearsal', startTime: '17:00', role: 'Stage Manager', team: 'Production', status: 'needs-response' });
  return <Roster data={{ state: 'ready', assignments: [...assignments, other] }} initial={{ filter: { status: 'all', day: '2026-12-18' }, ui: { 102: REFUSED_DECLINE } }} />;
}

const REFUSED_CANCEL: ResponseUi = { phase: 'failed', response: 'cancel', reasonValueId: null, error: '', failureKind: 'refused' };
const SERVER_PAST: ResponseUi = {
  phase: 'failed',
  response: 'accept',
  reasonValueId: null,
  error: PAST_SERVICE_MESSAGE,
  failureKind: 'other',
};
const SERVER_CHANGED: ResponseUi = {
  phase: 'failed',
  response: 'decline',
  reasonValueId: null,
  error: CHANGED_MESSAGE,
  failureKind: 'other',
};

/** Rock took a Sunday service on 6 Dec before FIXTURE_TODAY; it still reads Needs response. */
function pastData(): RosterScreenProps['data'] {
  const past = assignment({
    attendanceId: 108,
    date: '2026-12-06',
    service: 'Sunday Service',
    startTime: '09:00',
    callTime: '07:30',
    role: 'FOH Engineer',
    team: 'Audio',
    status: 'needs-response',
  });
  return { state: 'ready', assignments: [past, ...volunteerAssignments()] };
}

/** Rock holds Favor Youth Night as Confirmed, so the decline's server message reports the change. */
function changedData(): RosterScreenProps['data'] {
  const assignments = volunteerAssignments().map((a) => (a.attendanceId === 102 ? { ...a, status: 'confirmed' as const } : a));
  return { state: 'ready', assignments };
}

/** Row only: a send that Rock may not have taken. Try again and the team leader step show on the row. */
export function RosterResponseRetryableRow() {
  return <Roster initial={{ ui: { 102: { phase: 'failed', response: 'accept', reasonValueId: null, error: '', failureKind: 'temporary' } } }} />;
}

/** Sheet: Rock refused "I can no longer serve" on a confirmed assignment. It stays Confirmed, with no Try again. */
export function RosterCancelRefused() {
  return <Roster initial={{ sheet: { kind: 'detail', id: 106 }, ui: { 106: REFUSED_CANCEL } }} />;
}

/** Row only: the same refused cancel, filtered to its day, with the Confirmed tag beside the failure. */
export function RosterCancelRefusedRow() {
  return <Roster initial={{ filter: { status: 'all', day: '2027-01-03' }, ui: { 106: REFUSED_CANCEL } }} />;
}

/** Sheet: a past service. The server's message replaces the generic text, and no Try again is offered. */
export function RosterPastServiceFailed() {
  return <Roster data={pastData()} initial={{ sheet: { kind: 'detail', id: 108 }, ui: { 108: SERVER_PAST } }} />;
}

/** Row only: the past service on its own day. */
export function RosterPastServiceRow() {
  return <Roster data={pastData()} initial={{ filter: { status: 'all', day: '2026-12-06' }, ui: { 108: SERVER_PAST } }} />;
}

/** Sheet: the server's message for a changed assignment, with the Confirmed status Rock read back. */
export function RosterChangedFailed() {
  return <Roster data={changedData()} initial={{ sheet: { kind: 'detail', id: 102 }, ui: { 102: SERVER_CHANGED } }} />;
}

/** Row only: the changed assignment keeps its true status beside the server's message. */
export function RosterChangedRow() {
  return <Roster data={changedData()} initial={{ ui: { 102: SERVER_CHANGED } }} />;
}
