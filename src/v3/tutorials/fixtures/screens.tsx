'use client';

import type { HomeDay, HomeServiceCard } from '@/lib/v3/home/nextServiceDay';
import { HomeDayScreen } from '@/v3/home/HomeDayScreen';
import { homeServiceHref } from '@/v3/home/homeReturn';
import '@/v3/home/home-day.css';
import { FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '@/v3/roster/fixtureData';
import { VOLUNTEER } from '@/v3/roster/fixtures';
import '@/v3/roster/leader/leader.css';
import '@/v3/roster/roster.css';
import { RosterScreen } from '@/v3/roster/RosterScreen';
import { FIXTURE_TEAM_IDS, fixtureLoaders, fixturePhotoSrc, VIEWER_TODAY, volunteerScope } from '@/v3/roster/viewer/fixtureData';
import '@/v3/roster/viewer/viewer.css';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/ui/campus-menu/campus-menu.css';

/** The first cues of the fixtures' Sunday Service, in minutes after the start. */
const RUNDOWN: [number, string][] = [
  [0, 'Fast Songs'],
  [15, 'MC1'],
  [18, 'Slow Songs'],
  [38, 'MC2'],
  [43, 'Just A Minute'],
  [44, 'Sermon'],
  [89, 'Ministry Time and Salvation Altar Call'],
  [104, 'Wrap-up and Announcements'],
];

function card(id: number, hour: number, heading: string, role?: string): HomeServiceCard {
  const cues = RUNDOWN.map(([offset, title], i) => {
    const total = hour * 60 + offset;
    return { id: id * 100 + i, title, time: `${Math.floor(total / 60) % 12 || 12}:${String(total % 60).padStart(2, '0')}` };
  });
  return { id, heading, meta: 'Main Auditorium · Sunday service', serving: role ? { role } : null, rundown: { state: 'ready', cues }, href: homeServiceHref(id) };
}

const DAY: HomeDay = {
  state: 'ready',
  date: '2026-12-13',
  heading: 'Sunday, Dec 13',
  meta: ['Manila', 'Main Auditorium', '2 services'],
  cards: [card(4101, 9, '9AM', 'FOH Engineer'), card(4102, 11, '11AM')],
};

/** The 9AM service is running, whenever the screen opens (a full-day window on Manila's today). */
const liveReader = async (): Promise<TodayService[]> => [
  {
    id: 4101,
    name: 'MNL 9 AM',
    title: 'Sunday Service',
    dateKey: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()),
    timeZone: 'Asia/Manila',
    campusName: 'Manila',
    window: { start: 0, end: 24 * 60 },
  } as TodayService,
];

function Home({ day, live = false }: { day: HomeDay; live?: boolean }) {
  return (
    <AppShell user={VOLUNTEER} connectAi current="home" readLiveNav={live ? liveReader : undefined}>
      <HomeDayScreen day={day} onReload={() => undefined} campus={live ? 'MNL' : null} />
    </AppShell>
  );
}

export const TutorialHome = () => <Home day={DAY} />;
export const TutorialHomeLive = () => <Home day={DAY} live />;
export const TutorialHomeNone = () => <Home day={{ state: 'none', campusName: 'Manila' }} />;

/** What Bea has accepted by the time the signal drops in the video: Favor Youth Night and the Christmas Eve service. */
const ACCEPTED = [102, 104];

/** My roster as a volunteer sees it in the app, with the read-only Team grid beside it. */
function Roster({ online = true, accepted = [] }: { online?: boolean; accepted?: number[] }) {
  const assignments = volunteerAssignments().map((a) => (accepted.includes(a.attendanceId) ? { ...a, status: 'confirmed' as const } : a));
  return (
    <AppShell user={VOLUNTEER} connectAi current="roster">
      <RosterScreen
        today={FIXTURE_TODAY}
        data={{ state: 'ready', assignments }}
        respond={fixtureRespond}
        loadedAt={FIXTURE_LOADED_AT}
        online={online}
        initial={{ tip: false }}
        viewer={{
          scope: { ok: true, data: volunteerScope(['production']) },
          loaders: fixtureLoaders('ready'),
          homeCampus: 'MNL',
          today: VIEWER_TODAY,
          photoSrc: fixturePhotoSrc,
          initial: { view: 'mine', groupId: FIXTURE_TEAM_IDS.production },
        }}
      />
    </AppShell>
  );
}

export const TutorialRoster = () => <Roster />;
export const TutorialRosterOffline = () => <Roster online={false} accepted={ACCEPTED} />;
