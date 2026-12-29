'use client';

/**
 * Issue 543 C: made-up Home scenes with a Global card on Wednesday 20 January 2027. The cards are built by
 * the same pure steps the loader uses, from the server's own rows.
 */
import { compactRundown, campusShiftMinutes, readyHomeDay, type HomeRundown } from '@/lib/v3/home/nextServiceDay';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { buildServiceRow, type ServiceRow } from '@/lib/v3/services/serviceList';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/roster/roster.css';
import { HomeDayScreen } from './HomeDayScreen';
import { homeServiceHref } from './homeReturn';
import './home-day.css';

const BEA = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };
const BEN = { name: 'Ben Carter', initials: 'BC', campus: 'Brisbane', email: 'ben.carter@example.org' };

const NOW = new Date('2026-12-13T09:47:00+08:00');
const GLOBAL_ID = 7001;
const OWN_ID = 5301;

/** A cue's Manila start in minutes past midnight, and its title. */
type Cue = [number, string];
const PRAYER: Cue[] = [
  [17 * 60 + 30, 'Tech Check'],
  [17 * 60 + 50, 'Team Huddle'],
  [18 * 60, 'Welcome'],
  [18 * 60 + 3, 'Worship'],
  [18 * 60 + 10, 'Prayer Points'],
  [18 * 60 + 25, 'Closing Prayer and Blessing'],
];
const PRESENCE: Cue[] = [
  [18 * 60 + 30, 'Team huddle'],
  [19 * 60 + 15, 'Doors open'],
  [19 * 60 + 30, 'Worship'],
  [20 * 60 + 10, 'Prayer'],
  [20 * 60 + 40, 'Message'],
  [21 * 60 + 15, 'Closing'],
];

function rundown(row: ServiceRow, cues: Cue[]): HomeRundown {
  const activities = cues.map(
    ([plannedStartMinutes, titleText], i) => ({ id: row.id * 10 + i, titleText, plannedStartMinutes }) as PlanActivity,
  );
  return compactRundown(activities, true, campusShiftMinutes(row));
}

function day(campus: RunsheetCampusCode, campusName: string, withOwn: boolean, awaiting = false) {
  const build = (id: number, title: string) =>
    buildServiceRow({ id, title, canEdit: false, session: null, growSchedules: [], now: NOW, clockCampus: campus });
  const made = build(GLOBAL_ID, 'Global Prayer Night // January 20, 2027 // 6PM');
  // Issue 625: the same event before it has a runsheet.
  const shared: ServiceRow = awaiting
    ? { ...made, awaiting: { kind: 'global', scheduleId: 9001, manilaDate: '2027-01-20', manilaTime24: '18:00:00' } }
    : made;
  const own = build(OWN_ID, 'MNL Presence // January 20, 2027 // 7:30PM');
  const rows = withOwn ? [shared, own] : [shared];
  return readyHomeDay({
    campusName,
    date: '2027-01-20',
    rows,
    rundowns: rows.map((row) => (row.awaiting ? { state: 'awaiting' } : rundown(row, row.id === GLOBAL_ID ? PRAYER : PRESENCE))),
    assignments: [{ role: 'Stage Manager', status: 'confirmed', runsheet: { channelId: OWN_ID } } as MyAssignment],
    href: homeServiceHref,
  });
}

function Frame({ brisbane = false, live = false, offline = false, awaiting = false }: { brisbane?: boolean; live?: boolean; offline?: boolean; awaiting?: boolean }) {
  const value = brisbane ? day('BNE', 'Brisbane', false, awaiting) : day('MNL', 'Manila', true, awaiting);
  return (
    <AppShell user={brisbane ? BEN : BEA} rosterCount={1} current="home">
      <HomeDayScreen
        day={value}
        onReload={() => undefined}
        liveIds={live ? [GLOBAL_ID] : []}
        online={offline ? false : undefined}
        loadedAt="9:47 AM"
      />
    </AppShell>
  );
}

export const GlobalHome = () => <Frame />;
export const GlobalHomeBrisbane = () => <Frame brisbane />;
export const GlobalHomeLive = () => <Frame live />;
export const GlobalHomeOffline = () => <Frame offline />;
export const GlobalHomeAwaiting = () => <Frame awaiting />;
export const GlobalHomeAwaitingBrisbane = () => <Frame awaiting brisbane />;
