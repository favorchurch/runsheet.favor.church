'use client';

/** Issue 543: made-up services and screens. Clock: Sunday 13 December 2026, 9:47 AM Manila, as in the app's own fixtures. */
import { useMemo } from 'react';
import ServicesLoading from '@/app/(v3)/services/loading';
import type { HomeCue, HomeDay, HomeServiceCard } from '@/lib/v3/home/nextServiceDay';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { HomeDayScreen } from '@/v3/home/HomeDayScreen';
import { homeServiceHref } from '@/v3/home/homeReturn';
import '@/v3/home/home-day.css';
import '@/v3/roster/roster.css';
import { FIXTURE_NOW, PLANNER, fixtureData, fixtureServiceActions, fixtureTemplateActions } from '@/v3/services/fixtures/data';
import { createdEvent } from '@/v3/services/fixtures/globalData';
import { plannedEndInstant, type GlobalEventView } from '@/v3/services/global/model';
import type { ServiceGroupView, ServiceRowView } from '@/v3/services/model';
import { ServicesScreen } from '@/v3/services/ServicesScreen';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/services/services.css';
import '@/v3/templates/templates.css';
import '@/v3/ui/mini-loading.css';

const BEA = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };
const BEN = { name: 'Ben Carter', initials: 'BC', campus: 'Brisbane', email: 'ben.carter@example.org' };
const JI = { name: 'Ji-woo Park', initials: 'JP', campus: 'Seoul', email: 'jiwoo.park@example.org' };

type Key = ServiceRowView['group'];
const LABEL: Record<Key, string> = { today: 'Today', week: 'This week', later: 'Later', archived: 'Archived' };
let id = 600;
const row = (campus: RunsheetCampusCode, group: Key, date: string, name: string, time: string, kind: ServiceRowView['kind'], meta: string, extra: Partial<ServiceRowView> = {}): ServiceRowView => ({
  id: id++, title: campus + ' ' + name + ' // ' + date + ' // ' + time, name: campus + ' ' + name, campus, kind, date, time, group, canEdit: true, meta,
  flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly: null, ...extra.flags }, ...(extra.youServeRole ? { youServeRole: extra.youServeRole } : {}),
});
const serve = (role: string) => ({ youServeRole: role, flags: { youServe: true, changed: false, keyRolesUnfilled: false, teamOnly: null } });
const team = (teamOnly: 'Kids' | 'Grow') => ({ flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly } });

const MNL: ServiceRowView[] = [
  row('MNL', 'today', '2026-12-13', 'Crowne', '10AM', 'sunday', 'Sunday · 13 activities, ends 11:46 AM', serve('Service Producer')),
  row('MNL', 'today', '2026-12-13', 'Crowne Kids', '10AM', 'kids', 'Kids · 8 activities, ends 11:30 AM', team('Kids')),
  row('MNL', 'today', '2026-12-13', 'Podium', '5:30PM', 'sunday', 'Sunday · 13 activities, ends 7:16 PM'),
  row('MNL', 'week', '2026-12-16', 'Presence', '7PM', 'other', 'Midweek · 9 activities, ends 9:00 PM'),
  row('MNL', 'week', '2026-12-18', 'Favor Youth Night', '7PM', 'youth', 'Youth · From template, not edited yet'),
  row('MNL', 'week', '2026-12-19', 'Grow Class, Session 4', '2PM', 'grow', 'Grow · 6 activities, ends 4:16 PM', team('Grow')),
  row('MNL', 'later', '2026-12-20', 'Crowne', '10AM', 'sunday', 'Sunday · 13 activities, ends 11:46 AM'),
  row('MNL', 'later', '2026-12-20', 'Podium', '5:30PM', 'sunday', 'Sunday · 13 activities, ends 7:16 PM'),
  row('MNL', 'later', '2026-12-23', 'Presence', '7PM', 'other', 'Midweek · 9 activities, ends 9:00 PM'),
  row('MNL', 'later', '2026-12-24', 'Christmas Eve Candlelight Service', '6PM', 'other', '13 activities, ends 7:46 PM', serve('Assistant Service Producer')),
  row('MNL', 'later', '2026-12-31', 'Thanksgiving Night', '9PM', 'other', '11 activities, ends 12:15 AM'),
  row('MNL', 'later', '2027-01-20', 'Presence', '7:30PM', 'other', 'Midweek · 9 activities, ends 9:30 PM'),
  row('MNL', 'archived', '2026-12-09', 'Presence', '7PM', 'other', 'Midweek · 9 activities, ends 9:00 PM'),
  row('MNL', 'archived', '2026-12-06', 'Crowne', '10AM', 'sunday', 'Sunday · 13 activities, ends 11:46 AM'),
  row('MNL', 'archived', '2026-12-06', 'Podium', '5:30PM', 'sunday', 'Sunday · 13 activities, ends 7:16 PM'),
];
const BNE: ServiceRowView[] = [
  row('BNE', 'today', '2026-12-13', 'Kelvin Grove', '9:30AM', 'sunday', 'Sunday · 12 activities, ends 11:10 AM'),
  row('BNE', 'week', '2026-12-18', 'Favor Youth', '6:30PM', 'youth', 'Youth · 7 activities, ends 8:30 PM'),
  row('BNE', 'later', '2026-12-20', 'Kelvin Grove', '9:30AM', 'sunday', 'Sunday · 12 activities, ends 11:10 AM'),
];
const grouped = (rows: ServiceRowView[]): ServiceGroupView[] => (['today', 'week', 'later', 'archived'] as const).map((key) => ({ key, label: LABEL[key], services: rows.filter((r) => r.group === key) })).filter((g) => g.services.length);

/** Two Global runsheets that exist: a lunch-hour prayer this week and Global Prayer Night. */
export const GLOBAL: GlobalEventView[] = [
  createdEvent({ scheduleId: 9002, scheduleName: 'Global Prayer Hour', manilaDate: '2026-12-17', manilaTime24: '12:00:00', manilaTimeLabel: '12PM', manilaEndTime24: '13:00', runsheetId: 7002, activityCount: 5, plannedEnd: plannedEndInstant('2026-12-17', '12:00:00', 60) }),
  createdEvent(),
];

export type Who = 'planner' | 'viewer' | 'brisbane' | 'seoul';
export interface ServicesScene { who?: Who; global?: boolean; list?: 'full' | 'empty' | 'few' | 'error' | 'loading'; offline?: boolean }
const USERS = { planner: PLANNER, viewer: BEA, brisbane: BEN, seoul: JI };
const CAMPUS: Record<Who, RunsheetCampusCode> = { planner: 'MNL', viewer: 'MNL', brisbane: 'BNE', seoul: 'SEL' };

export function ServicesScene({ who = 'planner', global = false, list = 'full', offline = false }: ServicesScene) {
  const plans = who === 'planner';
  const campus = CAMPUS[who];
  const data = useMemo(() => {
    const base = fixtureData(true);
    const all = campus === 'BNE' ? BNE : campus === 'SEL' ? [] : MNL;
    const rows = (list === 'few' ? all.filter((r) => r.name.endsWith('Crowne')) : all).filter((r) => plans || (r.group !== 'archived' && !r.flags.teamOnly));
    return {
      ...base, campuses: [campus], initialCampus: campus, canPlan: plans, planning: plans ? base.planning : [], templates: plans ? base.templates : [],
      groups: list === 'empty' || list === 'error' ? [] : grouped(rows),
      ...(list === 'error' ? { error: 'Services could not be loaded from Rock. Try again.' } : {}),
    };
  }, [campus, list, plans]);
  return (
    <AppShell user={USERS[who]} rosterCount={1} current="services">
      {list === 'loading' ? <ServicesLoading /> : (
        <ServicesScreen data={data} serviceActions={fixtureServiceActions(true)} templateActions={fixtureTemplateActions} now={FIXTURE_NOW} online={offline ? false : undefined} globalRunsheets={global ? GLOBAL : undefined} />
      )}
    </AppShell>
  );
}

const cues = (start: number, list: [number, string][], from: number): HomeCue[] => list.map(([at, title], i) => {
  const total = start + at;
  return { id: from + i, title, time: (Math.floor(total / 60) % 12 || 12) + ':' + String(total % 60).padStart(2, '0') };
});
const PRAYER: [number, string][] = [[-30, 'Tech Check'], [-10, 'Team Huddle'], [0, 'Welcome'], [3, 'Worship'], [10, 'Prayer Points'], [25, 'Closing Prayer and Blessing']];
const MID: [number, string][] = [[-60, 'Team huddle'], [-15, 'Doors open'], [0, 'Worship'], [40, 'Prayer'], [70, 'Message'], [105, 'Closing']];
const card = (cardId: number, heading: string, meta: string, start: number, list: [number, string][], extra: Partial<HomeServiceCard> = {}): HomeServiceCard => ({
  id: cardId, heading, meta, serving: null, rundown: { state: 'ready', cues: cues(start, list, cardId * 10) }, href: homeServiceHref(cardId), ...extra,
});

export function HomeScene({ who = 'viewer', alone = false, live = false, offline = false }: { who?: Who; alone?: boolean; live?: boolean; offline?: boolean }) {
  const away = who === 'brisbane' ? 2 : who === 'seoul' ? 1 : 0;
  const hour = 18 + away;
  const global = card(7001, hour - 12 + 'PM', 'Global Prayer Night', hour * 60, PRAYER, { global: { manila: away ? '6PM MNL' : undefined } });
  const own = card(5301, '7:30PM', 'Presence', 19 * 60 + 30, MID, { serving: { role: 'Stage Manager' } });
  const cards = away || alone ? [global] : [global, own];
  const day: HomeDay = { state: 'ready', date: '2027-01-20', heading: 'Wednesday, Jan 20', meta: [USERS[who].campus, cards.length + (cards.length === 1 ? ' service' : ' services')], cards };
  return (
    <AppShell user={USERS[who]} rosterCount={1} current="home">
      <HomeDayScreen day={day} onReload={() => undefined} liveIds={live ? [7001] : []} online={offline ? false : undefined} loadedAt="9:47 AM" />
    </AppShell>
  );
}
