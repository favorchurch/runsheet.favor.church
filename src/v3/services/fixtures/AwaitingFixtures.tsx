'use client';

/**
 * Issue 625: made-up Services scenes with events that have no runsheet yet, on Tuesday 29 December 2026. The
 * rows are built by the server's own row builder, eight weeks of them, as the app would list.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { addDays } from '@/lib/v3/schedule/scheduleRule';
import { formatWordyDate } from '@/lib/growRunsheets';
import { buildServiceRow, groupServices } from '@/lib/v3/services/serviceList';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/templates/templates.css';
import '@/v3/ui/mini-loading.css';
import '../services.css';
import type { ServiceRowView } from '../model';
import { ServicesScreen } from '../ServicesScreen';
import type { ServiceActions, ServicesListData } from '../types';
import { PLANNER, fixtureData, fixtureServiceActions, fixtureTemplateActions } from './data';
import { TEMPLATES, globalEvent } from './globalData';

export const AWAITING_NOW = new Date('2026-12-29T16:20:00+08:00');

const PEOPLE = {
  MNL: { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' },
  BNE: { name: 'Ben Carter', initials: 'BC', campus: 'Brisbane', email: 'ben.carter@example.org' },
  SEL: { name: 'Ji-woo Park', initials: 'JP', campus: 'Seoul', email: 'jiwoo.park@example.org' },
} as const;

type Slot = [name: string, date: string, time: string];
const weekly = (name: string, first: string, times: string[], skip: string[] = []): Slot[] =>
  Array.from({ length: 8 }, (_, week) => addDays(first, week * 7))
    .filter((date) => date <= '2027-02-23' && !skip.includes(date))
    .flatMap((date) => times.map((time): Slot => [name, date, time]));

/** Services with a runsheet. */
const MADE: Record<RunsheetCampusCode, Slot[]> = {
  MNL: [
    ['MNL Metrotent', '2027-01-03', '10AM'], ['MNL Metrotent', '2027-01-03', '4PM'],
    ['MNL Prayer Night', '2027-01-18', '7PM'], ['MNL Prayer Night', '2027-01-19', '7PM'], ['MNL Prayer Night', '2027-01-21', '7PM'],
    ['MNL Presence Night', '2027-01-22', '8PM'],
  ],
  BNE: [['BNE Service', '2027-01-03', '10AM'], ['BNE Service', '2027-01-03', '5PM']],
  SEL: [['SEL Service', '2027-01-03', '3PM']],
};
/** Events without one. */
const WAITING: Record<RunsheetCampusCode, Array<[ServiceType, Slot[]]>> = {
  MNL: [
    ['sunday', weekly('MNL Crowne', '2027-01-10', ['9AM', '11:30AM', '3PM', '5:30PM'], ['2027-01-24'])],
    ['sunday', [['MNL Metrotent', '2027-01-24', '10AM'], ['MNL Metrotent', '2027-01-24', '4PM']]],
    ['youth', weekly('MNL Saturday Youth', '2027-01-16', ['1PM', '4PM'])],
    ['events', [['MNL Team Advance', '2027-01-23', '10AM']]],
  ],
  BNE: [
    ['sunday', weekly('BNE Service', '2027-01-10', ['10AM', '5PM'])],
    ['youth', weekly('BNE Friday Youth Service', '2027-01-15', ['7PM'])],
    ['events', [['BNE Family Night', '2027-02-09', '7PM']]],
  ],
  SEL: [['sunday', weekly('SEL Service', '2027-01-10', ['3PM'])]],
};

/** The Rock schedule of an event without a runsheet: one of its own each, so the create sheet has it chosen. */
const slotId = (campus: RunsheetCampusCode, group: number, slot: number) => 100 + group * 100 + slot + (campus === 'MNL' ? 0 : campus === 'BNE' ? 1000 : 2000);

/** The create sheet's schedules on a date: the same events the list shows. */
const scheduleChoices: ServiceActions['getScheduleChoices'] = async ({ campus, type, date }) => ({
  ok: true,
  choices: (WAITING[campus as RunsheetCampusCode] ?? []).flatMap(([kind, slots], group) =>
    slots.flatMap(([name, on, time], slot) => (kind === type && on === date ? [{ id: slotId(campus as RunsheetCampusCode, group, slot), name, time, categoryId: 0 }] : [])),
  ),
  canAddSchedule: true,
  timeZone: 'Asia/Manila',
});

export interface AwaitingScene {
  campus?: RunsheetCampusCode;
  editor?: boolean;
  /** Only the Global event is coming up. */
  bare?: boolean;
  /** Issues 637 and 638: an event with no start time, and one that Rock now has at another time than its runsheet. */
  odd?: boolean;
}

export function awaitingData({ campus = 'MNL', editor = false, bare = false, odd = false }: AwaitingScene): ServicesListData {
  const build = (id: number, [name, date, time]: Slot): ServiceRowView =>
    buildServiceRow({
      id,
      title: `${name} // ${formatWordyDate(date)} // ${time}`,
      canEdit: editor,
      session: null,
      growSchedules: [],
      now: AWAITING_NOW,
      clockCampus: campus,
    });
  const base = fixtureData(true);
  const shared: ServiceRowView = {
    ...build(-9001, ['Global Prayer Night', '2027-01-20', '6PM']),
    awaiting: { kind: 'global', scheduleId: 9001, manilaDate: '2027-01-20', manilaTime24: '18:00:00' },
  };
  const own = bare
    ? []
    : WAITING[campus].flatMap(([type, slots], i) =>
        slots.map((slot, j): ServiceRowView => {
          const scheduleId = slotId(campus, i, j);
          return { ...build(-scheduleId, slot), awaiting: { kind: 'campus', scheduleId, type } };
        }),
      );
  if (odd) {
    own.push(
      { ...build(-9101, ['MNL Day Away', '2027-01-06', '12AM']), canEdit: false, awaiting: { kind: 'campus', scheduleId: 9101, type: 'events', noTime: true } },
      {
        ...build(-9102, ['MNL Prayer Night', '2027-01-18', '7:30PM']),
        awaiting: { kind: 'campus', scheduleId: 9102, type: 'events', earlier: [{ id: 702, date: '2027-01-18', time: '7PM' }] },
      },
    );
  }
  const made = bare ? [] : MADE[campus].map((slot, i) => build(700 + i, slot));
  if (made[0]) made[0] = { ...made[0], flags: { ...made[0].flags, youServe: true } };
  return {
    ...base,
    groups: groupServices(made),
    awaiting: [shared, ...own],
    campuses: editor ? ['MNL', 'BNE', 'SEL'] : [campus],
    initialCampus: campus,
    canPlan: editor,
    planning: editor ? base.planning.map((p) => (p.campus === 'MNL' ? { ...p, campus } : p)) : [],
    templates: editor ? base.templates : [],
  };
}

export function AwaitingServices(scene: AwaitingScene) {
  const { campus = 'MNL', editor = false } = scene;
  return (
    <AppShell user={editor ? { ...PLANNER, campus: PEOPLE[campus].campus } : PEOPLE[campus]} rosterCount={1} current="services">
      <ServicesScreen
        data={awaitingData(scene)}
        serviceActions={{ ...fixtureServiceActions(true), getScheduleChoices: scheduleChoices }}
        templateActions={fixtureTemplateActions}
        now={AWAITING_NOW}
        global={
          editor
            ? {
                data: { events: [globalEvent({ canEdit: true })], canCreate: true, templates: TEMPLATES, viewerZone: campus },
                actions: { createGlobalRunsheet: async () => ({ ok: false, code: 'rock-error', error: 'Fixture only.' }) },
              }
            : null
        }
      />
    </AppShell>
  );
}

export const AwaitingEditor = () => <AwaitingServices editor />;
export const AwaitingOdd = () => <AwaitingServices editor odd />;
export const AwaitingEditorBrisbane = () => <AwaitingServices editor campus="BNE" />;
export const AwaitingEditorSeoul = () => <AwaitingServices editor campus="SEL" />;
export const AwaitingViewer = () => <AwaitingServices />;
export const AwaitingViewerBrisbane = () => <AwaitingServices campus="BNE" />;
export const AwaitingViewerSeoul = () => <AwaitingServices campus="SEL" />;
