'use client';

import '@/v3/shell/shell.css';
import '@/v3/roster/roster.css';
import '@/v3/home/home-day.css';
import '@/v3/arrival/skeleton/skeleton.css';
import '@/v3/signin/signin.css';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { useEffect, useState, type ReactNode } from 'react';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { campusToday } from '@/lib/v3/roster/rosterModel';
import { HomeSkeleton } from '@/v3/arrival/skeleton/HomeSkeleton';
import { HomeDayScreen, type SavedMarks } from '@/v3/home/HomeDayScreen';
import { TYPICAL } from '@/v3/home/homeDayFixtures';
import { OfflineSupport, whenDeviceClaimed } from '@/v3/offline/OfflineSupport';
import { saveHome } from '@/v3/offline/savedCopies';
import { formatConfirmed } from '@/v3/offline/time';
import { AppShell } from '@/v3/shell/AppShell';
import { SignInScreen } from '@/v3/signin/SignInScreen';
import { HomeArrival, HomeWaiting } from './HomeArrival';
import { HomeStage } from './HomeStage';

const USER = { name: 'Rina Torres', initials: 'RT', campus: 'Manila', email: 'rina.torres@example.org' };

// The Next.js development badge sits over the rail's account place. Fixtures only.
const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

/** The campus's today in these pictures: Sunday 20 December 2026, the service day TYPICAL shows. */
const CAMPUS_TODAY = new Date(2026, 11, 20, 10, 0);
/** A copy read the day before, so its label says which day. */
const READ_YESTERDAY = new Date(2026, 11, 19, 9, 41).toISOString();

function Frame({ saved, online }: { saved?: SavedMarks; online?: boolean }) {
  return (
    <AppShell user={USER} rosterCount={1} current="home">
      <style>{HIDE_DEV_BADGE}</style>
      <HomeDayScreen day={TYPICAL} saved={saved} online={online} />
    </AppShell>
  );
}

export const SavedHomeView = () => <Frame saved={{ time: '9:41 AM' }} />;
export const FreshHomeView = () => <Frame />;
export const SavedHomeFailedView = () => <Frame saved={{ time: '9:41 AM', failed: true, onRetry: () => undefined }} />;
export const SavedHomeOfflineView = () => <Frame saved={{ time: '9:41 AM', onRetry: () => undefined }} online={false} />;
export const SavedHomeEarlierView = () => <Frame saved={{ time: formatConfirmed(READ_YESTERDAY, CAMPUS_TODAY) }} />;

const PERSON = { personId: 1, accessStamp: 'fixture' };

type ReadyDay = Extract<HomeDay, { state: 'ready' }>;
/** The fresh day after a change of access: one service fewer than the saved copy holds. */
const NARROWED: ReadyDay = { ...(TYPICAL as ReadyDay), meta: ['Manila', 'Crowne', '1 service'], cards: (TYPICAL as ReadyDay).cards.slice(1) };

/**
 * Home as the app has it at "/": the real shell and stage over this browser's device store, holding a copy of
 * the service day `date`. The gallery is at another address, so Home's is given. A moment after the copy is
 * kept the server answers: `answer` as the page's content, or `refused` in place of the whole shell.
 */
function Staged({ date, held = TYPICAL as ReadyDay, answer, refused }: { date?: string; held?: ReadyDay; answer?: ReactNode; refused?: ReactNode }) {
  const [kept, setKept] = useState(false);
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    const day = { ...held, date: date ?? campusToday('MNL') };
    void whenDeviceClaimed(PERSON.personId)
      .then(() => saveHome(PERSON, { day, campus: 'MNL', readAt: new Date().toISOString() }))
      .then(() => setKept(true));
  }, [date, held]);
  useEffect(() => {
    if (!kept) return;
    const timer = window.setTimeout(() => setAnswered(true), 2_000);
    return () => window.clearTimeout(timer);
  }, [kept]);
  if (answered && refused) return <>{refused}</>;
  return (
    <PathnameContext.Provider value="/">
      <AppShell user={USER} current="home" confirmed={PERSON as never}>
        <style>{HIDE_DEV_BADGE}</style>
        <OfflineSupport personId={PERSON.personId} />
        {kept ? <HomeStage>{answered && answer ? answer : <HomeWaiting />}</HomeStage> : <HomeSkeleton />}
      </AppShell>
    </PathnameContext.Provider>
  );
}

/** Access taken away: the server refuses, and today's no-access screen stands alone, as the app's layout puts it. */
export const SavedHomeRefusedView = () => (
  <Staged refused={<SignInScreen state="ineligible" email={USER.email} />} />
);
/** Access changed and still allowed: the read carries a new stamp, so the copy goes and the fresh day is there. */
export const SavedHomeNewAccessView = () => (
  <Staged answer={<HomeArrival day={NARROWED} campus="MNL" readAt={new Date().toISOString()} stamp="changed" />} />
);
const [FIRST, SECOND, ...REST] = (TYPICAL as ReadyDay).cards;
/** A day whose second event has no runsheet yet (issue 625). */
const AWAITING: ReadyDay = { ...(TYPICAL as ReadyDay), cards: [FIRST, { ...SECOND, serving: null, rundown: { state: 'awaiting' }, href: null }, ...REST] };
/** Such a day, read back from this browser's device store while the current one is read. */
export const SavedHomeAwaitingView = () => <Staged held={AWAITING} />;
/** A copy of Saturday the 19th with the campus on Sunday the 20th: held back while the day is read. */
export const SavedHomePastDayView = () => <Staged date="2026-12-19" />;
/** The same, once the day has been read. */
export const SavedHomePastDayFreshView = () => (
  <Staged date="2026-12-19" answer={<HomeArrival day={TYPICAL} campus="MNL" readAt={new Date().toISOString()} stamp={PERSON.accessStamp} />} />
);
