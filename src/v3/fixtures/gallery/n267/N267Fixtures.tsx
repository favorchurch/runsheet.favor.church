'use client';

import { usePathname } from 'next/navigation';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { AppShell } from '@/v3/shell/AppShell';
import type { ReadLiveNav } from '@/v3/shell/liveNavigation';
import { PageHeader } from '@/v3/shell/PageHeader';
import { useShellLiveNavScope } from '@/v3/shell/ShellContext';
import '@/v3/shell/shell.css';

/**
 * Fixtures for the contextual Runsheet tab (issue 267, design R2). Each renders the real AppShell
 * with a static, mocked service scope and a reader that answers from this file. Nothing here reads
 * Rock, calls a server action or opens an authenticated route. Resize the window to see the phone
 * bar (under 900) or the rail (900 and up).
 */

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const SERVICE_ID = 267;
const DAY_MS = 24 * 60 * 60 * 1000;
const MANILA = 'Asia/Manila';
/** YYYY-MM-DD in Manila (the en-CA format), the shape a service's dateKey takes. */
const MANILA_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: MANILA });

type Phase = 'upcoming' | 'live' | 'ended';

/** A Manila service that is running now, starts tomorrow or ended yesterday, whenever the fixture opens. */
function service(phase: Phase): TodayService {
  const day = (offset: number) => MANILA_DAY.format(new Date(Date.now() + offset * DAY_MS));
  const dateKey = phase === 'live' ? day(0) : day(phase === 'upcoming' ? 1 : -1);
  return {
    id: SERVICE_ID,
    name: 'MNL ' + dateKey + ' 9:00 AM',
    title: 'Sunday Service',
    dateKey,
    timeZone: MANILA,
    campusName: 'Manila',
    window: phase === 'live' ? { start: 0, end: 24 * 60 } : { start: 9 * 60, end: 10 * 60 },
  };
}

const readers: Record<Phase, ReadLiveNav> = {
  upcoming: async () => [service('upcoming')],
  live: async () => [service('live')],
  ended: async () => [service('ended')],
};

/** Opens the fixture's service, the way the workspace does, at the fixture's own path. */
function OpenService() {
  const pathname = usePathname() ?? '';
  useShellLiveNavScope(pathname, 'MNL', SERVICE_ID);
  return null;
}

function Fixture({ title, note, phase, collapsed = false, page, homeCampus }: { title: string; note: string; phase?: Phase; collapsed?: boolean; page?: 'roster' | 'services'; homeCampus?: 'MNL' }) {
  return (
    <AppShell
      user={MARA}
      rosterCount={3}
      current={page ?? (phase ? 'runsheet' : 'services')}
      homeCampus={homeCampus}
      initialCollapsed={collapsed}
      readLiveNav={phase ? readers[phase] : undefined}
    >
      {phase && !page ? <OpenService /> : null}
      <PageHeader title={title} sub="Sunday 13 December · Manila" />
      <div className="v3-page">
        <p className="v3-muted">Fixture N267. {note}</p>
      </div>
    </AppShell>
  );
}

/** Services: three destinations, no fourth link and no live cue. */
export function N267Services() {
  return <Fixture title="Services" note="No service is open, so the navigation has three tabs." />;
}

/** An upcoming service is open: the ordinary Runsheet tab, with the orange indicator and no dot. */
export function N267Upcoming() {
  return <Fixture title="Sunday Service" phase="upcoming" note="An upcoming service is open: a fourth Runsheet tab with the ordinary indicator." />;
}

/** The open service is running now: the R2 soft orange tile, play icon and dot. */
export function N267Live() {
  return <Fixture title="Sunday Service" phase="live" note="The open service is live: the Runsheet tab is named Runsheet, service is live." />;
}

/** An ended service is open: the ordinary Runsheet tab again. */
export function N267Ended() {
  return <Fixture title="Sunday Service" phase="ended" note="An ended service is open: the Runsheet tab is ordinary again." />;
}

/** The live tab in the rail collapsed to 72. */
export function N267LiveCollapsed() {
  return <Fixture title="Sunday Service" phase="live" collapsed note="The open service is live, with the rail collapsed to icons." />;
}

/** The ordinary Runsheet tab in the rail collapsed to 72. */
export function N267UpcomingCollapsed() {
  return <Fixture title="Sunday Service" phase="upcoming" collapsed note="An upcoming service is open, with the rail collapsed to icons." />;
}

/** Runsheet#356: Roster during a live service. No service is open, and the live tab is still there. */
export function N356RosterLive() {
  return <Fixture title="Roster" page="roster" phase="live" homeCampus="MNL" note="A service is live; Roster selects none, and the live Runsheet tab shows." />;
}

/** Runsheet#356: Services during a live service. */
export function N356ServicesLive() {
  return <Fixture title="Services" page="services" phase="live" homeCampus="MNL" note="A service is live; Services selects none, and the live Runsheet tab shows." />;
}
