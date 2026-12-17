/**
 * Fixture data for the Services, New service and Templates renders (SPEC section 9). All names
 * are fictional; the clock is Sunday 13 December 2026, as in the reference renders.
 */
import type { ScheduleChoiceOption } from '@/server-actions/v3/services/scheduleChoices';
import type { TemplateRecord } from '@/lib/v3/templates/model';
import { weekdayOf } from '@/lib/v3/schedule/scheduleRule';
import type { TemplateView } from '@/v3/templates/model';
import type { TemplateActions } from '@/v3/templates/types';
import { choicesKey, type ChoicesState } from '../NewServiceSheet';
import type { NewServiceForm, ServiceGroupView, ServiceRowView } from '../model';
import type { CampusPlanningOptions, ServiceActions, ServicesPageData } from '../types';

export const FIXTURE_NOW = new Date('2026-12-13T09:47:00+08:00');

export const PLANNER = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

const flags = (over: Partial<ServiceRowView['flags']> = {}): ServiceRowView['flags'] => ({
  youServe: false,
  changed: false,
  keyRolesUnfilled: false,
  teamOnly: null,
  ...over,
});

const row = (over: Partial<ServiceRowView> & Pick<ServiceRowView, 'id' | 'name' | 'time' | 'date' | 'group'>): ServiceRowView => ({
  title: `MNL ${over.name} // ${over.date}`,
  campus: 'MNL',
  kind: 'sunday',
  canEdit: true,
  flags: flags(),
  ...over,
});

const SUNDAY_META = (ends: string) => `Main Auditorium · 13 activities, ends ${ends}`;

export const FIXTURE_GROUPS: ServiceGroupView[] = [
  {
    key: 'today',
    label: 'Today',
    services: [
      row({
        id: 101,
        name: 'Sunday Service',
        time: '9AM',
        date: '2026-12-13',
        group: 'today',
        meta: SUNDAY_META('10:46 AM'),
        youServeRole: 'Service Producer',
        changedLabel: 'Changed 12 min ago',
        flags: flags({ youServe: true, changed: true }),
      }),
      row({ id: 102, name: 'Sunday Service', time: '11AM', date: '2026-12-13', group: 'today', meta: SUNDAY_META('1:16 PM') }),
      row({ id: 103, name: 'Sunday Service', time: '4PM', date: '2026-12-13', group: 'today', meta: SUNDAY_META('5:46 PM') }),
    ],
  },
  {
    key: 'week',
    label: 'This week',
    services: [
      row({
        id: 104,
        name: 'Favor Youth Night',
        time: '7PM',
        date: '2026-12-18',
        group: 'week',
        kind: 'youth',
        meta: 'Level 2 Hall · From template, not edited yet',
      }),
      row({
        id: 105,
        name: 'Grow Class, Session 4',
        time: '2PM',
        date: '2026-12-19',
        group: 'week',
        kind: 'grow',
        meta: 'Room 3 · 13 activities, ends 4:16 PM',
        flags: flags({ teamOnly: 'Grow' }),
      }),
    ],
  },
  {
    key: 'later',
    label: 'Later',
    services: [
      row({
        id: 106,
        name: 'Sunday Service',
        time: '9AM',
        date: '2026-12-20',
        group: 'later',
        meta: SUNDAY_META('10:46 AM'),
        youServeRole: 'Service Producer',
        keyRolesLabel: '2 key roles unfilled',
        flags: flags({ youServe: true, keyRolesUnfilled: true }),
      }),
      row({ id: 107, name: 'Sunday Service', time: '11AM', date: '2026-12-20', group: 'later', meta: SUNDAY_META('1:16 PM') }),
      row({
        id: 108,
        name: 'Christmas Eve Candlelight Service',
        time: '6PM',
        date: '2026-12-24',
        group: 'later',
        kind: 'other',
        meta: SUNDAY_META('7:46 PM'),
        youServeRole: 'Assistant Service Producer',
        flags: flags({ youServe: true }),
      }),
    ],
  },
  {
    key: 'archived',
    label: 'Archived',
    services: [row({ id: 99, name: 'Sunday Service', time: '9AM', date: '2026-12-06', group: 'archived', meta: SUNDAY_META('10:46 AM') })],
  },
];

const EVENT_ID = '5b1f7c52-8a43-8e10-9d2b-0c6a4f3e1a77';

/**
 * cards-event-services: a two-session special event beside two separate Sunday services. The
 * Sunday services carry no event id, so they stay two rows; the event's sessions share one.
 */
export const FIXTURE_EVENT_GROUPS: ServiceGroupView[] = [
  {
    key: 'today',
    label: 'Today',
    services: [
      row({ id: 301, name: 'Sunday Service', time: '9AM', date: '2026-12-13', group: 'today', meta: SUNDAY_META('10:46 AM') }),
      row({ id: 302, name: 'Sunday Service', time: '11AM', date: '2026-12-13', group: 'today', meta: SUNDAY_META('1:16 PM') }),
    ],
  },
  {
    key: 'week',
    label: 'This week',
    services: [
      row({
        id: 311,
        name: 'Harvest Prayer Night',
        time: '9AM',
        date: '2026-12-18',
        group: 'week',
        kind: 'other',
        eventId: EVENT_ID,
        meta: 'Level 2 Hall · 9 activities, ends 10:30 AM',
        youServeRole: 'Prayer Lead',
        flags: flags({ youServe: true }),
      }),
      row({
        id: 312,
        name: 'Harvest Prayer Night',
        time: '7PM',
        date: '2026-12-18',
        group: 'week',
        kind: 'other',
        eventId: EVENT_ID,
        meta: 'Main Auditorium · 11 activities, ends 8:45 PM',
        changedLabel: 'Changed 12 min ago',
        keyRolesLabel: '2 key roles unfilled',
        flags: flags({ changed: true, keyRolesUnfilled: true }),
      }),
    ],
  },
];

export const FIXTURE_TEMPLATES: TemplateView[] = [
  { id: 901, name: 'Sunday Service', campus: 'MNL', type: 'sunday', isDefault: true, activityCount: 18, updated: '2026-12-02', canEdit: true },
  { id: 902, name: 'Youth Night', campus: 'MNL', type: 'youth', isDefault: true, activityCount: 11, updated: '2026-11-14', canEdit: true },
  { id: 903, name: 'Sunday Service', campus: 'BNE', type: 'sunday', isDefault: true, activityCount: 16, updated: '2026-11-29', canEdit: true },
];

export function fixturePlanning(canAddSchedules = true): CampusPlanningOptions[] {
  const types: CampusPlanningOptions['types'] = ['sunday', 'youth', 'kids', 'events'];
  const can = Object.fromEntries(types.map((t) => [t, canAddSchedules]));
  return [
    { campus: 'MNL', timeZone: 'Asia/Manila', types, canAddSchedules: can },
    { campus: 'BNE', timeZone: 'Australia/Brisbane', types, canAddSchedules: can },
  ];
}

export function fixtureData(canAddSchedules = true): ServicesPageData {
  return {
    groups: FIXTURE_GROUPS,
    campuses: ['MNL', 'BNE'],
    initialCampus: 'MNL',
    canPlan: true,
    planning: fixturePlanning(canAddSchedules),
    templates: FIXTURE_TEMPLATES,
    serviceSources: [{ id: 101, campus: 'MNL', label: 'Sunday Service · 9:00 AM, Sun 13 Dec' }],
  };
}

/** Rock schedules by type and date, as the reference renders show them. */
export function fixtureScheduleChoices(type: string, date: string): ScheduleChoiceOption[] {
  if (type === 'sunday' && weekdayOf(date) === 'SU') {
    return [
      { id: 501, name: 'Sunday Service', time: '9AM', categoryId: 1 },
      { id: 502, name: 'Sunday Service', time: '11AM', categoryId: 1 },
      { id: 503, name: 'Sunday Service', time: '4PM', categoryId: 1 },
    ];
  }
  if (type === 'events' && date === '2026-12-24') {
    return [{ id: 510, name: 'Christmas Eve Candlelight Service', time: '6PM', categoryId: 2 }];
  }
  return [];
}

const ZONES: Record<string, string> = { MNL: 'Asia/Manila', BNE: 'Australia/Brisbane', SEL: 'Asia/Seoul' };

export function fixtureServiceActions(canAddSchedule = true): ServiceActions {
  return {
    getScheduleChoices: async ({ campus, type, date }) => ({
      ok: true,
      choices: fixtureScheduleChoices(type, date),
      canAddSchedule,
      timeZone: ZONES[campus] ?? 'Asia/Manila',
    }),
    // Fixtures never write: every create reads as Rock refusing the schedule.
    createService: async () => ({ ok: false, code: 'schedule_rejected', message: 'Fixture only.' }),
  };
}

/** Loaded schedules for a form, so a fixture opens without a loading flash. */
export function seededChoices(form: Pick<NewServiceForm, 'campus' | 'type' | 'date'>, canAddSchedule = true) {
  const state: ChoicesState = {
    status: 'ready',
    choices: fixtureScheduleChoices(form.type, form.date),
    canAddSchedule,
    timeZone: ZONES[form.campus],
  };
  return { [choicesKey(form.campus, form.type, form.date)]: state };
}

const NOT_SAVED = { success: false as const, error: 'Fixture only: nothing is saved.' };

export const fixtureTemplateActions: TemplateActions = {
  createTemplate: async () => NOT_SAVED,
  updateTemplateSettings: async () => NOT_SAVED,
  duplicateTemplate: async () => NOT_SAVED,
  deleteTemplate: async () => NOT_SAVED,
};

export type { TemplateRecord };
