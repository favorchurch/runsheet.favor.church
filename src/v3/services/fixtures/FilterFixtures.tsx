'use client';

/**
 * Issue 543 B: made-up Services and Global scenes for the filter line.
 * Clock: Sunday 13 December 2026, 9:47 AM Manila, matching the stamped prototype.
 */
import { useEffect, useMemo, useState } from 'react';
import ServicesLoading from '@/app/(v3)/services/loading';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/templates/templates.css';
import '@/v3/ui/mini-loading.css';
import '../services.css';
import { GlobalList } from '../global/GlobalList';
import { plannedEndInstant, type GlobalEventView, type GlobalListData } from '../global/model';
import type { ServiceGroupView, ServiceRowView } from '../model';
import { useFilterAddressSync } from '../filter/FilterLine';
import { ServicesScreen } from '../ServicesScreen';
import type { ServicesListData } from '../types';
import { FIXTURE_NOW, PLANNER, fixtureData, fixtureServiceActions, fixtureTemplateActions } from './data';
import { createdEvent, globalEvent } from './globalData';

const BEA = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };

type GroupKey = ServiceRowView['group'];
const LABEL: Record<GroupKey, string> = { today: 'Today', week: 'This week', later: 'Later', archived: 'Archived' };

function makeRow(
  id: number,
  campus: RunsheetCampusCode,
  group: GroupKey,
  date: string,
  name: string,
  time: string,
  kind: ServiceRowView['kind'],
  meta: string,
  extra: Partial<ServiceRowView> = {},
): ServiceRowView {
  return {
    id,
    title: `${campus} ${name} // ${date} // ${time}`,
    name: `${campus} ${name}`,
    campus,
    kind,
    date,
    time,
    group,
    canEdit: true,
    meta,
    flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly: null, ...extra.flags },
    ...(extra.youServeRole ? { youServeRole: extra.youServeRole } : {}),
  };
}

const serve = (role: string) => ({ youServeRole: role, flags: { youServe: true, changed: false, keyRolesUnfilled: false, teamOnly: null } });
const team = (teamOnly: 'Kids' | 'Grow') => ({ flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly } });

const MNL_ROWS: ServiceRowView[] = [
  makeRow(600, 'MNL', 'today', '2026-12-13', 'Crowne', '10AM', 'sunday', 'Sunday · 13 activities, ends 11:46 AM', serve('Service Producer')),
  makeRow(601, 'MNL', 'today', '2026-12-13', 'Crowne Kids', '10AM', 'kids', 'Kids · 8 activities, ends 11:30 AM', team('Kids')),
  makeRow(602, 'MNL', 'today', '2026-12-13', 'Podium', '5:30PM', 'sunday', 'Sunday · 13 activities, ends 7:16 PM'),
  makeRow(603, 'MNL', 'week', '2026-12-16', 'Presence', '7PM', 'other', 'Midweek · 9 activities, ends 9:00 PM'),
  makeRow(604, 'MNL', 'week', '2026-12-18', 'Favor Youth Night', '7PM', 'youth', 'Youth · From template, not edited yet'),
  makeRow(605, 'MNL', 'week', '2026-12-19', 'Grow Class, Session 4', '2PM', 'grow', 'Grow · 6 activities, ends 4:16 PM', team('Grow')),
  makeRow(606, 'MNL', 'later', '2026-12-20', 'Crowne', '10AM', 'sunday', 'Sunday · 13 activities, ends 11:46 AM'),
  makeRow(607, 'MNL', 'later', '2026-12-20', 'Podium', '5:30PM', 'sunday', 'Sunday · 13 activities, ends 7:16 PM'),
  makeRow(608, 'MNL', 'later', '2026-12-23', 'Presence', '7PM', 'other', 'Midweek · 9 activities, ends 9:00 PM'),
  makeRow(609, 'MNL', 'later', '2026-12-24', 'Christmas Eve Candlelight Service', '6PM', 'other', '13 activities, ends 7:46 PM', serve('Assistant Service Producer')),
  makeRow(610, 'MNL', 'later', '2026-12-31', 'Thanksgiving Night', '9PM', 'other', '11 activities, ends 12:15 AM'),
  makeRow(611, 'MNL', 'later', '2027-01-20', 'Presence', '7:30PM', 'other', 'Midweek · 9 activities, ends 9:30 PM'),
  makeRow(612, 'MNL', 'archived', '2026-12-09', 'Presence', '7PM', 'other', 'Midweek · 9 activities, ends 9:00 PM'),
  makeRow(613, 'MNL', 'archived', '2026-12-06', 'Crowne', '10AM', 'sunday', 'Sunday · 13 activities, ends 11:46 AM'),
  makeRow(614, 'MNL', 'archived', '2026-12-06', 'Podium', '5:30PM', 'sunday', 'Sunday · 13 activities, ends 7:16 PM'),
];

const BNE_ROWS: ServiceRowView[] = [
  makeRow(700, 'BNE', 'today', '2026-12-13', 'Kelvin Grove', '9:30AM', 'sunday', 'Sunday · 12 activities, ends 11:10 AM'),
  makeRow(701, 'BNE', 'week', '2026-12-18', 'Favor Youth', '6:30PM', 'youth', 'Youth · 7 activities, ends 8:30 PM'),
  makeRow(702, 'BNE', 'later', '2026-12-20', 'Kelvin Grove', '9:30AM', 'sunday', 'Sunday · 12 activities, ends 11:10 AM'),
];

const grouped = (rows: ServiceRowView[]): ServiceGroupView[] =>
  (['today', 'week', 'later', 'archived'] as const)
    .map((key) => ({ key, label: LABEL[key], services: rows.filter((row) => row.group === key) }))
    .filter((group) => group.services.length > 0);

type Who = 'planner' | 'viewer';
const USERS = { planner: PLANNER, viewer: BEA };

function buildData(who: Who, list: 'full' | 'few' | 'empty' | 'error' | 'multi'): ServicesListData {
  const plans = who === 'planner';
  const base = fixtureData(true);
  const all = list === 'multi' ? [...MNL_ROWS, ...BNE_ROWS] : MNL_ROWS;
  const rows = (list === 'few' ? all.filter((row) => row.name.endsWith('Crowne')) : all).filter(
    (row) => plans || (row.group !== 'archived' && !row.flags.teamOnly),
  );
  return {
    ...base,
    campuses: list === 'multi' ? ['MNL', 'BNE'] : ['MNL'],
    initialCampus: 'MNL',
    canPlan: plans,
    planning: plans ? base.planning : [],
    templates: plans ? base.templates : [],
    groups: list === 'empty' || list === 'error' ? [] : grouped(rows),
    ...(list === 'error' ? { error: 'Services could not be loaded from Rock. Try again.' } : {}),
  };
}

function Scene({
  who = 'planner',
  list = 'full',
  offline = false,
  loading = false,
}: {
  who?: Who;
  list?: 'full' | 'few' | 'empty' | 'error' | 'multi';
  offline?: boolean;
  loading?: boolean;
}) {
  const data = useMemo(() => buildData(who, list), [who, list]);
  // As ServicesPageClient does on /services.
  useFilterAddressSync();
  return (
    <AppShell user={USERS[who]} rosterCount={1} current="services">
      {loading ? (
        <ServicesLoading />
      ) : (
        <ServicesScreen
          data={data}
          serviceActions={fixtureServiceActions(true)}
          templateActions={fixtureTemplateActions}
          now={FIXTURE_NOW}
          online={offline ? false : undefined}
        />
      )}
    </AppShell>
  );
}

export const FilterDefault = () => <Scene />;
export const FilterViewer = () => <Scene who="viewer" />;
export const FilterFew = () => <Scene who="viewer" list="few" />;
export const FilterEmpty = () => <Scene list="empty" />;
export const FilterError = () => <Scene list="error" />;
export const FilterLoading = () => <Scene loading />;
export const FilterOffline = () => <Scene offline />;
export const FilterMultiCampus = () => <Scene list="multi" />;

export function FilterLargest() {
  useEffect(() => {
    const html = document.documentElement;
    const prev = html.getAttribute('data-tc-size');
    html.setAttribute('data-tc-size', '3');
    return () => {
      if (prev === null) html.removeAttribute('data-tc-size');
      else html.setAttribute('data-tc-size', prev);
    };
  }, []);
  return <Scene />;
}

/** Resolves its list promise on window event "f543-resolve" to verify the filter line does not move. */
export function FilterStream() {
  // Held in the browser only: a promise the server can never resolve would keep the page response open.
  const [data, setData] = useState<Promise<ServicesListData> | null>(null);
  useEffect(() => {
    let done: () => void = () => undefined;
    const held = new Promise<ServicesListData>((resolve) => {
      done = () => resolve(buildData('planner', 'full'));
    });
    window.addEventListener('f543-resolve', done, { once: true });
    setData(held);
    return () => window.removeEventListener('f543-resolve', done);
  }, []);
  return (
    <AppShell user={PLANNER} rosterCount={1} current="services">
      {data ? (
        <ServicesScreen data={data} serviceActions={fixtureServiceActions(true)} templateActions={fixtureTemplateActions} now={FIXTURE_NOW} />
      ) : null}
    </AppShell>
  );
}

const GLOBAL_EVENTS: GlobalEventView[] = [
  createdEvent({
    scheduleId: 9002,
    scheduleName: 'Global Prayer Hour',
    manilaDate: '2026-12-17',
    manilaTime24: '12:00:00',
    manilaTimeLabel: '12PM',
    manilaEndTime24: '13:00',
    runsheetId: 7002,
    activityCount: 5,
    plannedEnd: plannedEndInstant('2026-12-17', '12:00:00', 60),
  }),
  createdEvent(),
  globalEvent({ scheduleId: 9003, scheduleName: 'Global Leaders Briefing', manilaDate: '2027-01-27' }),
];

export function FilterGlobal() {
  const data: GlobalListData = {
    events: GLOBAL_EVENTS,
    canCreate: true,
    templates: fixtureData(true).templates.map((t) => ({ campus: t.campus, templates: [{ id: t.id, name: t.name, type: t.type, isDefault: t.isDefault }] })),
    viewerZone: 'MNL',
  };
  return (
    <AppShell user={PLANNER} rosterCount={1} current="services">
      <div className="v3-page v3-svcs">
        <GlobalList
          data={data}
          now={FIXTURE_NOW}
          actions={{
            createGlobalRunsheet: async () => ({ ok: false, code: 'rock-error', error: 'Fixture only.' }),
          }}
        />
      </div>
    </AppShell>
  );
}
