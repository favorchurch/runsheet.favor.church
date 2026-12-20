'use client';

import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/ui/campus-menu/campus-menu.css';
import { FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import '../leader/leader.css';
import '../roster.css';
import { RosterScreen, type RosterScreenProps } from '../RosterScreen';
import {
  FIXTURE_TEAM_IDS,
  fixtureLoaders,
  fixturePhotoSrc,
  staffScope,
  STAFF_USER,
  viewerAssignments,
  VIEWER_TODAY,
  VOLUNTEER_USER,
  volunteerScope,
  type FixtureGridMode,
} from './fixtureData';
import type { ViewerInitial } from './types';
import './viewer.css';

function Viewer({
  who = 'vol1',
  grid = 'ready',
  initial,
  online = true,
  assignments,
}: {
  who?: 'vol1' | 'vol2' | 'staff';
  grid?: FixtureGridMode;
  initial?: ViewerInitial;
  online?: boolean;
  assignments?: RosterScreenProps['data'];
}) {
  const staff = who === 'staff';
  const scope = staff ? staffScope() : volunteerScope(who === 'vol2' ? ['production', 'worship'] : ['production']);
  return (
    <AppShell user={staff ? STAFF_USER : VOLUNTEER_USER} rosterCount={1} current="roster">
      <RosterScreen
        today={FIXTURE_TODAY}
        data={assignments ?? { state: 'ready', assignments: staff ? [] : viewerAssignments() }}
        respond={fixtureRespond}
        loadedAt={FIXTURE_LOADED_AT}
        online={online}
        initial={{ tip: false }}
        viewer={{
          scope: { ok: true, data: scope },
          loaders: fixtureLoaders(grid),
          homeCampus: 'MNL',
          today: VIEWER_TODAY,
          photoSrc: fixturePhotoSrc,
          initial: { view: 'team', groupId: FIXTURE_TEAM_IDS.production, ...initial },
        }}
      />
    </AppShell>
  );
}

/** vol1: a volunteer on one team, Production, in the current window. */
export function ViewerVolunteer() {
  return <Viewer />;
}
/** vol2: a volunteer on two teams, with the Team select, on Worship. */
export function ViewerTwoTeams() {
  return <Viewer who="vol2" initial={{ groupId: FIXTURE_TEAM_IDS.worship }} />;
}
/** staff: Manila staff with every Manila team in one optgroup and no assignments, so no calendar. */
export function ViewerStaff() {
  return <Viewer who="staff" />;
}
/** next: the six weeks after the current window, with Today. */
export function ViewerNext() {
  return <Viewer initial={{ offset: 1 }} />;
}
/** prev: the six weeks before the current window, Past and muted. */
export function ViewerPrev() {
  return <Viewer initial={{ offset: -1 }} />;
}
/** loading, empty (next window), error (Try again recovers) and offline states. */
export function ViewerLoading() {
  return <Viewer grid="loading" />;
}
export function ViewerEmpty() {
  return <Viewer grid="empty" initial={{ offset: 1 }} />;
}
export function ViewerError() {
  return <Viewer grid="error" />;
}
export function ViewerOffline() {
  return <Viewer online={false} />;
}
/** mine: My roster for a viewer, with the tabs and no subtitle. */
export function ViewerMine() {
  return <Viewer initial={{ view: 'mine' }} assignments={{ state: 'ready', assignments: volunteerAssignments() }} />;
}
