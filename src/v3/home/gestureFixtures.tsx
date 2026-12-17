'use client';

import { useEffect, type ReactNode } from 'react';
import { MotionProvider, OFFLINE_MAX_TRAVEL, type MotionPreference } from '@/v3/motion';
import { FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '@/v3/roster/fixtureData';
import { VOLUNTEER } from '@/v3/roster/fixtures';
import '@/v3/roster/roster.css';
import { RosterScreen, type RosterScreenProps } from '@/v3/roster/RosterScreen';
import type { MyAssignment } from '@/v3/roster/model';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import './home.css';
import { HomeScreen } from './HomeScreen';

/**
 * Assignment gesture stills (SPEC 14.15, renders MG-19 to MG-31, MG-44, MG-D5, MG-T4, MG-T5). Each is the
 * real screen with one row drawn part way through a swipe, or a sheet open, on fixture data. A pose is
 * the row's travel in px, right is positive.
 */

/** Scroll the page so the first element matching `selector` has its top `top` px below the top of the screen. */
function ScrollTo({ selector, top }: { selector: string; top: number }) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const target = document.querySelector(selector);
      if (target) window.scrollTo(0, window.scrollY + target.getBoundingClientRect().top - top);
    });
    return () => cancelAnimationFrame(frame);
  }, [selector, top]);
  return null;
}

function Page({ motion = 'expressive', children }: { motion?: MotionPreference; children: ReactNode }) {
  return <MotionProvider preference={motion}>{children}</MotionProvider>;
}

/** Fixture assignments with some responses already settled. */
function withStatus(changes: Record<number, Partial<MyAssignment>>): MyAssignment[] {
  return volunteerAssignments().map((a) => ({ ...a, ...changes[a.attendanceId] }));
}

function Roster({
  motion,
  rosterCount = 3,
  scroll,
  assignments = volunteerAssignments(),
  ...props
}: Partial<RosterScreenProps> & {
  motion?: MotionPreference;
  rosterCount?: number;
  scroll?: { selector: string; top: number };
  assignments?: MyAssignment[];
}) {
  return (
    <Page motion={motion}>
      <AppShell user={VOLUNTEER} rosterCount={rosterCount} current="roster">
        <RosterScreen
          today={FIXTURE_TODAY}
          data={{ state: 'ready', assignments }}
          respond={fixtureRespond}
          loadedAt={FIXTURE_LOADED_AT}
          online
          {...props}
          initial={{ tip: false, ...props.initial }}
        />
      </AppShell>
      {scroll ? <ScrollTo {...scroll} /> : null}
    </Page>
  );
}

/** Where the stamped phone renders have the list: the legend just under the page bar. */
const LEGEND = { selector: '.v3-legend', top: 112 };

const SENDING = { 102: { phase: 'sending', response: 'accept', reasonValueId: null } } as const;

/** MG-19: the first-use tip above the assignments. */
export function GestureTipAssignments() {
  return <Roster initial={{ tip: true }} scroll={{ selector: '.v3-tip', top: 104 }} />;
}

/** MG-20: a short swipe right shows Accept at 104 px and leaves it open. */
export function AssignmentPartial() {
  return <Roster initial={{ pose: { 102: 104 } }} scroll={LEGEND} />;
}

/** MG-21 and MG-T4: past the arm point the label reads "Release to accept". */
export function AssignmentArmed() {
  return <Roster initial={{ pose: { 102: 240 } }} scroll={LEGEND} />;
}

export function AssignmentArmedTablet() {
  return <Roster initial={{ pose: { 103: 400 } }} />;
}

/**
 * MG-22 and MG-23: released. The row has sprung back over the green track and shows Sending to Rock.
 * No green wash (S2): the stamped still shows the row at rest.
 */
export function AssignmentSending() {
  return <Roster initial={{ ui: SENDING }} scroll={LEGEND} />;
}

/** MG-24: Rock confirmed. The tag reads Confirmed and the toast says so. */
export function AssignmentConfirmed() {
  return (
    <Roster
      rosterCount={2}
      assignments={withStatus({ 102: { status: 'confirmed' } })}
      initial={{ toast: 'Accepted. Rock confirmed your response.' }}
      scroll={LEGEND}
    />
  );
}

/** MG-25: Rock did not confirm. Needs response stays, "Response not sent" shows and the buttons remain. */
export function AssignmentFailed() {
  return (
    <Roster
      initial={{ ui: { 102: { phase: 'failed', response: 'accept', reasonValueId: null, error: '', failureKind: 'refused' } } }}
      scroll={LEGEND}
    />
  );
}

/** MG-26: a swipe left shows Decline. */
export function AssignmentDeclineRevealed() {
  return <Roster initial={{ pose: { 104: -104 } }} scroll={{ selector: '.v3-asg-sw[data-dir]', top: 332 }} />;
}

/** MG-27, MG-T5: the confirmation for a team that asks for a reason, five 44 px choices. */
export function DeclineWithReason() {
  return <Roster initial={{ sheet: { kind: 'decline', id: 104, response: 'decline', from: 'row' } }} />;
}

/** MG-28: Decline pressed with no choice. The message shows and focus is on the first reason. */
export function DeclineReasonRequired() {
  return <Roster initial={{ sheet: { kind: 'decline', id: 104, response: 'decline', from: 'row', showError: true } }} />;
}

/** MG-29: a team that asks for no reason. */
export function DeclineNoReason() {
  return <Roster initial={{ sheet: { kind: 'decline', id: 102, response: 'decline', from: 'row' } }} />;
}

/** MG-30: offline, the row resists and stops at the 28 px cap (OFFLINE_MAX_TRAVEL), where a finger stops too. */
export function AssignmentOfflineSwipe() {
  return <Roster online={false} initial={{ pose: { 102: OFFLINE_MAX_TRAVEL } }} scroll={{ selector: '.v3-legend', top: 147 }} />;
}

/** MG-31: Home's Needs your response rows swipe the same way. */
export function HomeSwipe() {
  return (
    <Page>
      <AppShell user={VOLUNTEER} rosterCount={3} current="home">
        <HomeScreen
          today={FIXTURE_TODAY}
          campusName={VOLUNTEER.campus}
          canPlan={false}
          roster={{ state: 'ready', assignments: volunteerAssignments() }}
          respond={fixtureRespond}
          services={{ state: 'ready', items: [] }}
          changes={{ state: 'ready', items: [] }}
          loadedAt={FIXTURE_LOADED_AT}
          online
          initial={{ pose: { 103: 104 }, tip: false }}
        />
      </AppShell>
      <ScrollTo selector=".v3-asg-sw[data-dir]" top={344} />
    </Page>
  );
}

/** A refused cancellation remains confirmed and is excluded from Home's response list. */
export function HomeCancelRefused() {
  return (
    <Page>
      <AppShell user={VOLUNTEER} rosterCount={3} current="home">
        <HomeScreen
          today={FIXTURE_TODAY}
          campusName={VOLUNTEER.campus}
          canPlan={false}
          roster={{ state: 'ready', assignments: volunteerAssignments() }}
          respond={fixtureRespond}
          services={{ state: 'ready', items: [] }}
          changes={{ state: 'ready', items: [] }}
          loadedAt={FIXTURE_LOADED_AT}
          online
          initial={{ tip: false, ui: { 106: { phase: 'failed', response: 'cancel', reasonValueId: null, error: '', failureKind: 'refused' } } }}
        />
      </AppShell>
    </Page>
  );
}

/** MG-44: reduced motion. The tip line shows and nothing slides. */
export function ReducedMotionTip() {
  return <Roster motion="reduced" initial={{ tip: true }} scroll={{ selector: '.v3-tip', top: 104 }} />;
}
