'use client';

import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import {
  FIXTURE_LOADED_AT,
  FIXTURE_TODAY,
  fixtureRespond,
  plannerAssignments,
  volunteerAssignments,
} from '@/v3/roster/fixtureData';
import { VOLUNTEER } from '@/v3/roster/fixtures';
import '@/v3/roster/roster.css';
import { HomeScreen, type HomeScreenProps } from './HomeScreen';
import './home.css';
import type { HomeChange, HomeEventCard, HomeService } from './types';

const PLANNER = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const VIEWER = { name: 'Jun Dela Cruz', initials: 'JD', campus: 'Manila', email: 'jun.delacruz@example.org' };
const PLANNER_BNE = { name: 'Dan Walker', initials: 'DW', campus: 'Brisbane', email: 'dan.walker@example.org' };

const svc = (
  id: number,
  date: string,
  title: string,
  meta: string,
  extra: Partial<HomeService> = {},
): HomeService => ({ id, date, title, meta, href: `/services/${id}`, ...extra });

const MAIN = 'Main Auditorium';

function manilaServices(viewer: 'planner' | 'volunteer'): HomeService[] {
  const serving = viewer === 'planner' ? 'Service Producer' : 'FOH Engineer';
  return [
    svc(4101, '2026-12-13', 'Sunday Service · 9:00 AM', `${MAIN} · 13 activities, ends 10:46 AM`, {
      youServe: serving,
      changed: 'Changed 12 min ago',
    }),
    svc(4102, '2026-12-13', 'Sunday Service · 11:00 AM', `${MAIN} · 13 activities, ends 1:16 PM`),
    svc(4103, '2026-12-13', 'Sunday Service · 4:00 PM', `${MAIN} · 13 activities, ends 5:46 PM`),
    ...(viewer === 'planner'
      ? [
          svc(4105, '2026-12-18', 'Favor Youth Night · 7:00 PM', 'Level 2 Hall · From template, not edited yet'),
          svc(4106, '2026-12-19', 'Grow Class, Session 4 · 2:00 PM', 'Room 3 · 13 activities, ends 4:16 PM', {
            teamOnly: 'Grow',
          }),
          svc(4110, '2026-12-20', 'Sunday Service · 9:00 AM', `${MAIN} · 13 activities, ends 10:46 AM`, {
            youServe: serving,
            unfilled: 2,
          }),
          svc(4111, '2026-12-20', 'Sunday Service · 11:00 AM', `${MAIN} · 13 activities, ends 1:16 PM`),
        ]
      : [
          svc(4110, '2026-12-20', 'Sunday Service · 9:00 AM', `${MAIN} · 13 activities, ends 10:46 AM`),
          svc(4112, '2026-12-20', 'Sunday Service · 11:00 AM', `${MAIN} · 13 activities, ends 1:16 PM`, {
            youServe: serving,
          }),
          svc(4124, '2026-12-24', 'Christmas Eve Candlelight Service · 6:00 PM', `${MAIN} · 13 activities, ends 7:46 PM`),
        ]),
  ];
}

const CHANGES: HomeChange[] = [
  {
    id: 4101,
    title: 'Sunday Service · 9:00 AM',
    summary: 'Sermon is now 45 min. Ministry Time and Wrap-up start 3 min later. Paolo Reyes, 12 min ago.',
    href: '/services/4101',
  },
];

type User = typeof VOLUNTEER;

function Home({ user, rosterCount, ...props }: Partial<HomeScreenProps> & { user: User; rosterCount: number }) {
  return (
    <AppShell user={user} rosterCount={rosterCount} current="home">
      <HomeScreen
        today={FIXTURE_TODAY}
        campusName={user.campus}
        canPlan={false}
        roster={{ state: 'ready', assignments: [] }}
        respond={fixtureRespond}
        services={{ state: 'ready', items: [] }}
        changes={{ state: 'ready', items: [] }}
        loadedAt={FIXTURE_LOADED_AT}
        online
        {...props}
      />
    </AppShell>
  );
}

/** M01 / D02 / T01 / S01: volunteer. Serving first, then changes, then services they can view. */
export function HomeVolunteer() {
  return (
    <Home
      user={VOLUNTEER}
      rosterCount={3}
      roster={{ state: 'ready', assignments: volunteerAssignments() }}
      services={{ state: 'ready', items: manilaServices('volunteer') }}
      changes={{ state: 'ready', items: CHANGES }}
    />
  );
}

/** M10: the volunteer Home offline. Accept and Decline are disabled with the reason. */
export function HomeOffline() {
  return (
    <Home
      user={VOLUNTEER}
      rosterCount={3}
      online={false}
      roster={{ state: 'ready', assignments: volunteerAssignments() }}
      services={{ state: 'ready', items: manilaServices('volunteer') }}
      changes={{ state: 'ready', items: CHANGES }}
    />
  );
}

/** M02 / D01: planner who also serves. Planning leads; serving is a strip on phones, the side on desktop. */
export function HomePlannerServes() {
  return (
    <Home
      user={PLANNER}
      rosterCount={1}
      canPlan
      roster={{ state: 'ready', assignments: plannerAssignments() }}
      services={{ state: 'ready', items: manilaServices('planner') }}
      changes={{ state: 'ready', items: CHANGES }}
    />
  );
}

/** M03: view only, no assignments. Empty serving, changes, then services they can view. */
export function HomeViewOnly() {
  return (
    <Home
      user={VIEWER}
      rosterCount={0}
      services={{
        state: 'ready',
        items: manilaServices('volunteer').map((s) => ({ ...s, youServe: undefined })),
      }}
      changes={{ state: 'ready', items: CHANGES }}
    />
  );
}

/** M04: planner with no assignments (Brisbane). Services they plan, then empty serving. */
export function HomePlannerNoAssignments() {
  return (
    <Home
      user={PLANNER_BNE}
      rosterCount={0}
      canPlan
      today={FIXTURE_TODAY}
      services={{
        state: 'ready',
        items: [
          svc(5101, '2026-12-13', 'Sunday Service · 9:30 AM', 'Kelvin Grove Hall · 13 activities, ends 11:16 AM'),
          svc(5102, '2026-12-20', 'Sunday Service · 9:30 AM', 'Kelvin Grove Hall · 13 activities, ends 11:16 AM'),
        ],
      }}
    />
  );
}

/**
 * cards-event-home: a two-session special event is one card, beside two separate Sunday services
 * (they carry no event id). Each session time is its own link with its own flags.
 */
export function HomeEventCards() {
  const event: HomeEventCard = {
    kind: 'event',
    key: '5b1f7c52-8a43-8e10-9d2b-0c6a4f3e1a77|MNL|2026-12-18',
    date: '2026-12-18',
    title: 'Harvest Prayer Night',
    sessions: [
      { id: 4301, time: '9:00 AM', youServe: 'Prayer Lead', href: '/services/4301' },
      { id: 4302, time: '7:00 PM', changed: 'Changed 12 min ago', unfilled: 2, href: '/services/4302' },
    ],
  };
  return (
    <Home
      user={PLANNER}
      rosterCount={0}
      canPlan
      services={{
        state: 'ready',
        items: [
          svc(4101, '2026-12-13', 'Sunday Service · 9:00 AM', `${MAIN} · 13 activities, ends 10:46 AM`),
          svc(4102, '2026-12-13', 'Sunday Service · 11:00 AM', `${MAIN} · 13 activities, ends 1:16 PM`),
          event,
        ],
      }}
    />
  );
}

/** Home when Rock could not be read for the roster or the services. */
export function HomeError() {
  return (
    <Home
      user={VOLUNTEER}
      rosterCount={0}
      roster={{ state: 'error' }}
      services={{ state: 'error' }}
      onReload={() => undefined}
    />
  );
}
