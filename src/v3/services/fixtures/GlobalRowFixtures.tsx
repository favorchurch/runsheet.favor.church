'use client';

/**
 * Issue 543 C: made-up Services scenes with Global rows. Clock: Sunday 13 December 2026, 9:47 AM Manila,
 * as in the stamped prototype. The rows are built by the server's own row builder, so each campus's date,
 * time and group of a Global runsheet are the ones the app would give.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { buildServiceRow, groupServices } from '@/lib/v3/services/serviceList';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/templates/templates.css';
import '@/v3/ui/mini-loading.css';
import '../services.css';
import type { ServiceRowView } from '../model';
import { ServicesScreen } from '../ServicesScreen';
import type { ServicesListData } from '../types';
import { FIXTURE_NOW, PLANNER, fixtureData, fixtureServiceActions, fixtureTemplateActions } from './data';

const BEA = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };
const BEN = { name: 'Ben Carter', initials: 'BC', campus: 'Brisbane', email: 'ben.carter@example.org' };
const JI = { name: 'Ji-woo Park', initials: 'JP', campus: 'Seoul', email: 'jiwoo.park@example.org' };

type Spec = [title: string, meta: string, serves?: string];

const MANILA: Spec[] = [
  ['MNL Crowne // December 13, 2026 // 10AM', 'Sunday · 13 activities, ends 11:46 AM', 'Service Producer'],
  ['MNL Crowne Kids // December 13, 2026 // 10AM', 'Kids · 8 activities, ends 11:30 AM'],
  ['MNL Podium // December 13, 2026 // 5:30PM', 'Sunday · 13 activities, ends 7:16 PM'],
  ['MNL Presence // December 16, 2026 // 7PM', 'Midweek · 9 activities, ends 9:00 PM'],
  ['MNL Favor Youth Night // December 18, 2026 // 7PM', 'Youth · From template, not edited yet'],
  ['MNL Grow Class, Session 4 // December 19, 2026 // 2PM', 'Grow · 6 activities, ends 4:16 PM'],
  ['MNL Crowne // December 20, 2026 // 10AM', 'Sunday · 13 activities, ends 11:46 AM'],
  ['MNL Podium // December 20, 2026 // 5:30PM', 'Sunday · 13 activities, ends 7:16 PM'],
  ['MNL Presence // December 23, 2026 // 7PM', 'Midweek · 9 activities, ends 9:00 PM'],
  ['MNL Christmas Eve Candlelight Service // December 24, 2026 // 6PM', '13 activities, ends 7:46 PM', 'Assistant Service Producer'],
  ['MNL Thanksgiving Night // December 31, 2026 // 9PM', '11 activities, ends 12:15 AM'],
  ['MNL Presence // January 20, 2027 // 7:30PM', 'Midweek · 9 activities, ends 9:30 PM'],
  ['MNL Presence // December 9, 2026 // 7PM', 'Midweek · 9 activities, ends 9:00 PM'],
  ['MNL Crowne // December 6, 2026 // 10AM', 'Sunday · 13 activities, ends 11:46 AM'],
];

const BRISBANE: Spec[] = [
  ['BNE Kelvin Grove // December 13, 2026 // 9:30AM', 'Sunday · 12 activities, ends 11:10 AM'],
  ['BNE Favor Youth // December 18, 2026 // 6:30PM', 'Youth · 7 activities, ends 8:30 PM'],
  ['BNE Kelvin Grove // December 20, 2026 // 9:30AM', 'Sunday · 12 activities, ends 11:10 AM'],
];

/** The two Global runsheets, planned in Manila, with each campus's planned end. */
const GLOBAL: Array<{ title: string; meta: Record<RunsheetCampusCode, string> }> = [
  {
    title: 'Global Prayer Hour // December 17, 2026 // 12PM',
    meta: { MNL: '5 activities, ends 1PM', BNE: '5 activities, ends 3PM', SEL: '5 activities, ends 2PM' },
  },
  {
    title: 'Global Prayer Night // January 20, 2027 // 6PM',
    meta: { MNL: '6 activities, ends 6:30PM', BNE: '6 activities, ends 8:30PM', SEL: '6 activities, ends 7:30PM' },
  },
];

type Who = 'planner' | 'viewer' | 'brisbane' | 'seoul';
const PEOPLE: Record<Who, { user: typeof BEA; campus: RunsheetCampusCode; own: Spec[] }> = {
  planner: { user: PLANNER, campus: 'MNL', own: MANILA },
  viewer: { user: BEA, campus: 'MNL', own: MANILA },
  brisbane: { user: BEN, campus: 'BNE', own: BRISBANE },
  // A campus with only Global coming up.
  seoul: { user: JI, campus: 'SEL', own: [] },
};

function rows(who: Who): ServiceRowView[] {
  const { campus, own } = PEOPLE[who];
  const plans = who === 'planner';
  const build = (id: number, title: string) =>
    buildServiceRow({ id, title, canEdit: plans, session: null, growSchedules: [], now: FIXTURE_NOW, clockCampus: campus });
  const campusRows = own.map(([title, meta, serves], i): ServiceRowView => {
    const row = build(600 + i, title);
    return { ...row, meta, youServeRole: serves, flags: { ...row.flags, youServe: Boolean(serves) } };
  });
  const shared = GLOBAL.map(({ title, meta }, i): ServiceRowView => ({ ...build(7002 - i, title), meta: meta[campus] }));
  // Only planners are sent finished services, and Kids and Grow rows go to their teams.
  return [...campusRows, ...shared].filter((row) => plans || (row.group !== 'archived' && !row.flags.teamOnly));
}

function data(who: Who): ServicesListData {
  const plans = who === 'planner';
  const base = fixtureData(true);
  const { campus } = PEOPLE[who];
  return {
    ...base,
    groups: groupServices(rows(who)),
    campuses: [campus],
    initialCampus: campus,
    canPlan: plans,
    planning: plans ? base.planning : [],
    templates: plans ? base.templates : [],
  };
}

function Scene({ who }: { who: Who }) {
  return (
    <AppShell user={PEOPLE[who].user} rosterCount={1} current="services">
      <ServicesScreen data={data(who)} serviceActions={fixtureServiceActions(true)} templateActions={fixtureTemplateActions} now={FIXTURE_NOW} />
    </AppShell>
  );
}

export const GlobalRowsPlanner = () => <Scene who="planner" />;
export const GlobalRowsViewer = () => <Scene who="viewer" />;
export const GlobalRowsBrisbane = () => <Scene who="brisbane" />;
export const GlobalRowsSeoul = () => <Scene who="seoul" />;
