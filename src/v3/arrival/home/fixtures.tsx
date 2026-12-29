'use client';

import '@/v3/shell/shell.css';
import '@/v3/roster/roster.css';
import '@/v3/home/home-day.css';
import { HomeDayScreen, type SavedMarks } from '@/v3/home/HomeDayScreen';
import { TYPICAL } from '@/v3/home/homeDayFixtures';
import { AppShell } from '@/v3/shell/AppShell';

const USER = { name: 'Rina Torres', initials: 'RT', campus: 'Manila', email: 'rina.torres@example.org' };

// The Next.js development badge sits over the rail's account place. Fixtures only.
const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

function Frame({ saved }: { saved?: SavedMarks }) {
  return (
    <AppShell user={USER} rosterCount={1} current="home">
      <style>{HIDE_DEV_BADGE}</style>
      <HomeDayScreen day={TYPICAL} saved={saved} />
    </AppShell>
  );
}

export const SavedHomeView = () => <Frame saved={{ time: '9:41 AM' }} />;
export const FreshHomeView = () => <Frame />;
