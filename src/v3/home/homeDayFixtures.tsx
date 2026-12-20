'use client';

import type { HomeCue, HomeDay, HomeServiceCard } from '@/lib/v3/home/nextServiceDay';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/roster/roster.css';
import { HomeDayScreen } from './HomeDayScreen';
import { homeServiceHref } from './homeReturn';
import './home-day.css';

const USER = { name: 'Rina Torres', initials: 'RT', campus: 'Manila', email: 'rina.torres@example.org' };

/** Sample rundowns in runsheet order; minutes after the start. */
const SERVICE: [number, string][] = [
  [0, 'Welcome'],
  [5, 'Worship'],
  [25, 'Offering'],
  [31, 'Church news'],
  [37, 'Message'],
  [73, 'Response & prayer'],
  [86, 'Closing'],
];
const LONG: [number, string][] = [
  [-20, 'Doors open'],
  [-10, 'Team huddle'],
  [-5, 'Countdown video'],
  [0, 'Welcome'],
  [5, 'Worship'],
  [9, 'Song two'],
  [15, 'Song three'],
  [20, 'Prayer transition'],
  [25, 'Offering'],
  [31, 'Church news'],
  [37, 'Message'],
  [65, 'Reflection with a long title that has to wrap on a narrow phone without clipping'],
  [73, 'Response & prayer'],
  [86, 'Closing'],
  [92, 'After-service music'],
  [100, 'Team reset'],
];

function cues(startHour: number, list: [number, string][], idBase: number): HomeCue[] {
  return list.map(([offset, title], i) => {
    const total = startHour * 60 + offset;
    const h = Math.floor(total / 60);
    return { id: idBase + i, title, time: `${h % 12 || 12}:${String(total % 60).padStart(2, '0')}` };
  });
}

const card = (id: number, heading: string, meta: string, extra: Partial<HomeServiceCard>): HomeServiceCard => ({
  id,
  heading,
  meta,
  serving: null,
  rundown: { state: 'empty' },
  href: homeServiceHref(id),
  ...extra,
});

function day(cards: HomeServiceCard[], venue = 'Crowne'): HomeDay {
  return {
    state: 'ready',
    date: '2026-12-20',
    heading: 'Sunday, Dec 20',
    meta: ['Manila', venue, `${cards.length} ${cards.length === 1 ? 'service' : 'services'}`].filter(Boolean),
    cards,
  };
}

const TYPICAL = day([
  card(5101, '10 AM', 'Crowne · Sunday service', { rundown: { state: 'ready', cues: cues(10, SERVICE, 100) } }),
  card(5102, '4 PM', 'Crowne · Sunday service', {
    serving: { role: 'Troubleshooters' },
    rundown: { state: 'ready', cues: cues(16, SERVICE, 200) },
  }),
]);

const LONG_DAY = day([
  card(5101, '10 AM', 'Crowne · Sunday service', { rundown: { state: 'ready', cues: cues(10, LONG, 100) } }),
  card(5102, '4 PM', 'Crowne · Sunday service', {
    serving: { role: 'Troubleshooters' },
    rundown: { state: 'ready', cues: cues(16, LONG, 300) },
  }),
]);

const BLANK = day([
  card(5101, '10 AM', 'Crowne · Sunday service', { rundown: { state: 'ready', cues: cues(10, SERVICE, 100) } }),
  card(5102, '4 PM', 'Crowne · Sunday service', { serving: { role: 'Troubleshooters' }, rundown: { state: 'empty' } }),
]);

const MIXED = day(
  [
    card(5201, '9 AM', 'Crowne · Sunday service', {
      serving: { role: '' },
      rundown: {
        state: 'ready',
        cues: SERVICE.map(([, title], i) => ({ id: 400 + i, title, time: null })),
      },
    }),
    card(5202, '11:30 AM', 'Metrotent · Sunday service', { rundown: { state: 'error' } }),
    card(5203, '6 PM', 'Metrotent · Youth', { rundown: { state: 'ready', cues: cues(18, SERVICE.slice(0, 3), 500) } }),
  ],
  '',
);

/** The 10 AM service is running now, whenever the fixture opens (a full-day window on Manila's today). */
const liveReader = async (): Promise<TodayService[]> => [
  {
    id: 5101,
    name: 'MNL 10 AM',
    title: 'Sunday Service',
    dateKey: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()),
    timeZone: 'Asia/Manila',
    campusName: 'Manila',
    window: { start: 0, end: 24 * 60 },
  } as TodayService,
];

function Frame({ day: value, live = false }: { day: HomeDay; live?: boolean }) {
  return (
    <AppShell user={USER} rosterCount={1} current="home" readLiveNav={live ? liveReader : undefined}>
      <HomeDayScreen day={value} onReload={() => undefined} campus={live ? 'MNL' : null} />
    </AppShell>
  );
}

export const HomeDayTypical = () => <Frame day={TYPICAL} />;
export const HomeDayLive = () => <Frame day={TYPICAL} live />;
export const HomeDayLong = () => <Frame day={LONG_DAY} />;
export const HomeDayBlank = () => <Frame day={BLANK} />;
export const HomeDayMixed = () => <Frame day={MIXED} />;
export const HomeDayNone = () => <Frame day={{ state: 'none', campusName: 'Manila' }} />;
export const HomeDayError = () => <Frame day={{ state: 'error', campusName: 'Manila' }} />;
