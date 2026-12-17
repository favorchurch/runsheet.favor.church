'use client';

import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import { FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from './fixtureData';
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

/** M09: Rock did not confirm; the assignment keeps Needs response and offers Try again. */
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
