'use client';

import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/ui/campus-menu/campus-menu.css';
import { assignment, FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond } from '../fixtureData';
import '../roster.css';
import { RosterScreen, type RosterScreenProps } from '../RosterScreen';
import { fixtureLoaders, fixtureScope, LEADER_TODAY, LEADER_USER, personIdOf, PRODUCTION, SECURITY, WELCOME_BNE, type FixtureGridMode } from './fixtureData';
import './leader.css';
import type { LeaderInitial } from './types';

/** Mara's own roster: the personal view every leader keeps. */
function leaderAssignments() {
  return [
    assignment({ attendanceId: 201, date: '2026-12-13', service: 'Sunday Service', startTime: '09:00', role: 'Service Producer', team: 'Production', status: 'confirmed' }),
    assignment({ attendanceId: 202, date: '2026-12-20', service: 'Sunday Service', startTime: '09:00', role: 'Service Producer', team: 'Production', status: 'needs-response' }),
    assignment({
      attendanceId: 203,
      date: '2026-12-24',
      service: 'Christmas Eve Candlelight Service',
      startTime: '18:00',
      role: 'Assistant Service Producer',
      team: 'Production',
      status: 'confirmed',
    }),
  ];
}

/** The picker (T4) wires here. Fixtures only count calls on window, so captures can show a cell did not call it. */
const noEdit = () => {
  const w = window as Window & { __rlEditCalls?: number };
  w.__rlEditCalls = (w.__rlEditCalls ?? 0) + 1;
};

/** Mara's roster on the set-up day: an ingress, a service, an egress, and one declined. */
function setUpAssignments() {
  const on = (attendanceId: number, service: string, startTime: string, status: 'confirmed' | 'needs-response' | 'declined') =>
    assignment({ attendanceId, date: '2027-01-03', service, startTime, role: 'Camera 1', team: 'Production', status });
  return [
    on(211, 'MNL Ingress', '00:00', 'confirmed'),
    on(212, 'MNL Metrotent 10AM', '10:00', 'needs-response'),
    on(213, 'MNL Metrotent 4PM', '16:00', 'declined'),
    on(214, 'MNL Egress', '20:00', 'needs-response'),
  ];
}

function Leader({
  view = 'team',
  grid = 'ready',
  teams,
  initial,
  roster,
  online = true,
}: {
  view?: LeaderInitial['view'];
  grid?: FixtureGridMode;
  teams?: Parameters<typeof fixtureScope>[0];
  initial?: Omit<LeaderInitial, 'view'>;
  roster?: Partial<RosterScreenProps>['initial'];
  online?: boolean;
}) {
  return (
    <AppShell user={LEADER_USER} rosterCount={1} current="roster">
      <RosterScreen
        today={FIXTURE_TODAY}
        data={{ state: 'ready', assignments: grid === 'set-up' ? setUpAssignments() : leaderAssignments() }}
        respond={fixtureRespond}
        loadedAt={FIXTURE_LOADED_AT}
        online={online}
        initial={roster}
        leader={{
          scope: { ok: true, data: fixtureScope(teams) },
          loaders: fixtureLoaders(grid),
          onEdit: noEdit,
          homeCampus: 'MNL',
          today: LEADER_TODAY,
          initial: { view, ...initial },
        }}
      />
    </AppShell>
  );
}

/** phone, desktop, weeks: Team grid for Production from 20 Dec. */
export function LeaderTeamGrid() {
  return <Leader />;
}
/** Runsheet#361: long position names wrap at words, and the column subtitles wrap instead of clipping. */
export function LeaderTeamLongNames() {
  return <Leader grid="long-names" />;
}
/** runsheet#455: a team with one service a day, so the day band is one column wide. */
export function LeaderTeamOneService() {
  return <Leader teams={[SECURITY]} />;
}
/** edit, desktop-edit: Edit on, persistent cues. */
export function LeaderTeamEdit() {
  return <Leader initial={{ edit: true }} />;
}
/** past: Past open, muted read-only history before the weeks. */
export function LeaderTeamPast() {
  return <Leader initial={{ past: true, edit: true }} />;
}
/** jump: the weeks start at 10 Jan. */
export function LeaderTeamJump() {
  return <Leader initial={{ start: '2027-01-10' }} />;
}
/** campus: Brisbane's Welcome team, with its own two local times. */
export function LeaderTeamBrisbane() {
  return <Leader initial={{ campus: 'BNE' }} />;
}
/** team-only: a leader of one team on one campus has no campus button. */
export function LeaderTeamOnly() {
  return <Leader teams={[PRODUCTION]} />;
}
/** Leader of a Brisbane team only. */
export function LeaderTeamBrisbaneOnly() {
  return <Leader teams={[WELCOME_BNE]} />;
}
/** loading, empty, error (Try again recovers) and refused read states. */
export function LeaderTeamLoading() {
  return <Leader grid="loading" />;
}
export function LeaderTeamEmpty() {
  return <Leader grid="empty" />;
}
export function LeaderTeamError() {
  return <Leader grid="error" />;
}
export function LeaderTeamRefused() {
  return <Leader grid="refused" />;
}
/** offline: no shortcuts, Edit disabled. */
export function LeaderTeamOffline() {
  return <Leader online={false} />;
}
/** member, phone-person: Bea across the weeks. */
export function LeaderMember() {
  return <Leader view="member" initial={{ personId: personIdOf(0) }} />;
}
/** blackout: Hannah is unavailable all day on 20 Dec. */
export function LeaderMemberBlackout() {
  return <Leader view="member" initial={{ personId: personIdOf(2) }} />;
}
/** narrow: Member schedule with Edit on. */
export function LeaderMemberEdit() {
  return <Leader view="member" initial={{ personId: personIdOf(0), edit: true }} />;
}
/** overlap: Member schedule with two duties at the same time on 20 Dec, Edit on. */
export function LeaderMemberOverlap() {
  return <Leader view="member" grid="overlap" initial={{ personId: personIdOf(0), edit: true }} />;
}
/** Ingress, egress and declined people (Rico, 31 Dec 2026), on each of the three views. */
export function LeaderSetUpTeam() {
  return <Leader grid="set-up" />;
}
export function LeaderSetUpEdit() {
  return <Leader grid="set-up" initial={{ edit: true }} />;
}
export function LeaderSetUpMember() {
  return <Leader view="member" grid="set-up" initial={{ personId: personIdOf(2) }} />;
}
export function LeaderSetUpMine() {
  return <Leader view="mine" grid="set-up" />;
}
/** personal, calendar: My roster stays the default for leaders. */
export function LeaderMine() {
  return <Leader view="mine" />;
}
/** selected: a marked day beside the team views opened My roster filtered to 20 Dec. */
export function LeaderMineSelected() {
  return <Leader view="mine" roster={{ filter: { status: 'all', day: '2026-12-20' } }} />;
}
