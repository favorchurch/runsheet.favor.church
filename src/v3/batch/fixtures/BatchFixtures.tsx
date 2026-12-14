'use client';

import { useEffect } from 'react';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { AppShell } from '@/v3/shell/AppShell';
import { choicesKey, type NewServiceSheetProps } from '@/v3/services/NewServiceSheet';
import { ServicesScreen } from '@/v3/services/ServicesScreen';
import { scheduleValue, templateValue, type NewServiceForm } from '@/v3/services/model';
import {
  FIXTURE_NOW,
  PLANNER,
  fixtureData,
  fixtureTemplateActions,
  seededChoices,
} from '@/v3/services/fixtures/data';
import type { ServicesPageData } from '@/v3/services/types';
import type { InitialBatch } from '../useBatchCreate';
import {
  GROW_CHOICES,
  GROW_DATES,
  GROW_SCHEDULE,
  SUNDAY_9,
  fixtureBatchActions,
  fixtureRun,
  groupsAfterBatch,
  growKnown,
  growOptions,
  sundayOptions,
} from './data';
import '@/v3/shell/shell.css';
import '@/v3/services/services.css';
import '@/v3/templates/templates.css';

const FORM: NewServiceForm = {
  startFrom: templateValue(901),
  campus: 'MNL',
  type: 'sunday',
  date: '2026-12-27',
  schedule: scheduleValue(SUNDAY_9),
  name: '',
  repeats: 'once',
  startTime: '',
  endTime: '',
  days: [],
  lastDate: '',
};

/** Where the sheet body (or the page) is scrolled to, as in the render. */
type Scroll = 'end' | { selector: string; offset?: number } | null;

function Screen({
  date = '2026-12-27',
  batch,
  data,
  sheet = true,
  online = true,
  scroll = 'end',
  sheetProps,
  form,
}: {
  date?: string;
  batch?: InitialBatch;
  data?: ServicesPageData;
  sheet?: boolean;
  online?: boolean;
  scroll?: Scroll;
  sheetProps?: Partial<NewServiceSheetProps>;
  form?: Partial<NewServiceForm>;
}) {
  const full = { ...FORM, date, ...form };
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!scroll) return;
      const body = document.querySelector<HTMLElement>('.v3-sheet-b');
      const box = sheet ? body : document.scrollingElement;
      if (!box) return;
      if (scroll === 'end') {
        box.scrollTop = box.scrollHeight;
        return;
      }
      const target = document.querySelector<HTMLElement>(scroll.selector);
      if (!target) return;
      const top = sheet && body ? target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop : target.getBoundingClientRect().top + window.scrollY;
      box.scrollTop = top - (scroll.offset ?? 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [scroll, sheet]);
  return (
    <AppShell user={PLANNER} rosterCount={1} current="services">
      <ServicesScreen
        data={data ?? fixtureData(true)}
        serviceActions={fixtureBatchActions()}
        templateActions={fixtureTemplateActions}
        initialSheet={sheet ? 'newService' : null}
        now={FIXTURE_NOW}
        sheetProps={{
          initialForm: full,
          initialChoices: seededChoices(full, true),
          initialBatch: { options: full.type === 'grow' ? growOptions() : sundayOptions(full.date), ...batch },
          online,
          onCreated: () => undefined,
          ...sheetProps,
        }}
      />
    </AppShell>
  );
}

const sessions = (date: string): InitialBatch => ({ mode: 'sessions', options: sundayOptions(date) });
const upcoming = (count: number, extra: Partial<InitialBatch> = {}): InitialBatch => ({
  mode: 'upcoming',
  count,
  options: sundayOptions('2026-12-20'),
  ...extra,
});

/** B01: Create for options, This service only. */
export const CreateForOptions = () => <Screen scroll={{ selector: '.v3-ns .v3-field:nth-of-type(3)', offset: 4 }} />;
/** B02: All sessions, 3 new. */
export const AllSessionsPreview = () => <Screen batch={sessions('2026-12-27')} />;
/** B03, BD01, BT01: All sessions, 2 already exist. */
export const AllSessionsSomeExist = () => <Screen date="2026-12-20" batch={sessions('2026-12-20')} />;
/** B04: All sessions, nothing to create. */
export const AllSessionsNothing = () => <Screen date="2026-12-13" batch={sessions('2026-12-13')} />;
/** B05 and B14: Upcoming dates, 4. */
export const UpcomingPreview = () => <Screen date="2026-12-20" batch={upcoming(4)} />;
/** B15: Upcoming dates, scrolled to the top of the Create for block. */
export const UpcomingTop = () => (
  <Screen date="2026-12-20" batch={upcoming(4)} scroll={{ selector: '.v3-bt', offset: 4 }} />
);
/** B06: a typed count outside the range, after submit. */
export const UpcomingCountError = () => (
  <Screen date="2026-12-20" batch={upcoming(4, { draft: '12', countError: true })} />
);
/** BD02: Upcoming dates, 6. */
export const UpcomingSix = () => <Screen date="2026-12-20" batch={upcoming(6)} />;

const run27 = (states: Parameters<typeof fixtureRun>[3], phase: 'run' | 'done') =>
  fixtureRun(sundayOptions('2026-12-27'), 'sessions', 0, states, phase);

/** B07, BD03: Creating 2 of 3. */
export const CreatingProgress = () => <Screen batch={{ run: run27(['done', 'busy', 'wait'], 'run') }} scroll={null} />;
/** B08, BD05: all created. */
export const ResultCreated = () => <Screen batch={{ run: run27(['done', 'done', 'done'], 'done') }} scroll={null} />;
/** B09, BD04: partial failure with a skip. */
export const ResultPartial = () => (
  <Screen
    date="2026-12-20"
    batch={{ run: fixtureRun(sundayOptions('2026-12-20'), 'upcoming', 4, ['done', 'done', 'fail'], 'done') }}
    scroll={null}
  />
);
/** B10: nothing created. */
export const ResultNothing = () => <Screen batch={{ run: run27(['fail', 'fail', 'fail'], 'done') }} scroll={null} />;
/** B11: offline, batch options disabled. */
export const OfflineOptions = () => (
  <Screen online={false} scroll={{ selector: '.v3-ns .v3-two', offset: -24 }} />
);

const GROW_TYPES: ServiceType[] = ['grow'];
function growData(): ServicesPageData {
  const data = fixtureData(true);
  return { ...data, planning: data.planning.map((p) => ({ ...p, types: GROW_TYPES, canAddSchedules: { grow: true } })) };
}
const GROW_FORM: Partial<NewServiceForm> = { type: 'grow', date: GROW_DATES[0], schedule: scheduleValue(GROW_SCHEDULE), startFrom: 'empty' };

/** B12: Grow course, all remaining sessions. */
export const GrowCourse = () => (
  <Screen
    data={growData()}
    form={GROW_FORM}
    batch={{ mode: 'course', options: growOptions() }}
    sheetProps={{
      knownRunsheets: growKnown(),
      initialChoices: {
        [choicesKey('MNL', 'grow', GROW_DATES[0])]: {
          status: 'ready',
          choices: GROW_CHOICES,
          canAddSchedule: true,
          timeZone: 'Asia/Manila',
        },
      },
    }}
  />
);

/** B13: the Services list after a batch, with the new runsheets in Later. */
export const ServicesAfterBatch = () => (
  <Screen
    sheet={false}
    data={{ ...fixtureData(true), groups: groupsAfterBatch() }}
    scroll={{ selector: '.v3-svcs-grp:nth-of-type(2)', offset: 4 }}
  />
);
