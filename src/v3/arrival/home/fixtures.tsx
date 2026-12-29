'use client';

import '@/v3/shell/shell.css';
import '@/v3/roster/roster.css';
import '@/v3/home/home-day.css';
import '@/v3/arrival/skeleton/skeleton.css';
import { useEffect, useState } from 'react';
import { campusToday } from '@/lib/v3/roster/rosterModel';
import { HomeSkeleton } from '@/v3/arrival/skeleton/HomeSkeleton';
import { HomeDayScreen, type SavedMarks } from '@/v3/home/HomeDayScreen';
import { TYPICAL } from '@/v3/home/homeDayFixtures';
import { OfflineSupport, whenDeviceClaimed } from '@/v3/offline/OfflineSupport';
import { saveHome } from '@/v3/offline/savedCopies';
import { formatConfirmed } from '@/v3/offline/time';
import { AppShell } from '@/v3/shell/AppShell';
import { HomeStage, useHomeStage } from './HomeStage';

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

/** The page's read, made with other access than this load confirmed. */
function ReadWithOtherAccess() {
  const { deliver } = useHomeStage();
  useEffect(
    () => deliver?.({ day: new Promise(() => undefined), campus: 'MNL', readAt: new Date().toISOString(), stamp: 'changed', own: false }),
    [deliver],
  );
  return null;
}

/** The real stage over this browser's device store: the copy shows, then a read says access has changed. */
export function SavedHomeAccessLostView() {
  const [lost, setLost] = useState(false);
  const [kept, setKept] = useState(false);
  useEffect(() => {
    void whenDeviceClaimed(PERSON.personId)
      .then(() => saveHome(PERSON, { day: { ...TYPICAL, date: campusToday('MNL') } as typeof TYPICAL, campus: 'MNL', readAt: new Date().toISOString() }))
      .then(() => setKept(true));
  }, []);
  useEffect(() => {
    if (!kept) return;
    const timer = window.setTimeout(() => setLost(true), 1_500);
    return () => window.clearTimeout(timer);
  }, [kept]);
  return (
    <AppShell user={USER} current="home" confirmed={PERSON as never}>
      <style>{HIDE_DEV_BADGE}</style>
      <OfflineSupport personId={PERSON.personId} />
      {kept ? (
        <HomeStage>
          {lost ? <ReadWithOtherAccess /> : null}
          <HomeSkeleton />
        </HomeStage>
      ) : null}
    </AppShell>
  );
}
