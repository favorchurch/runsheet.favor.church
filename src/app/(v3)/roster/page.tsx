import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import '@/v3/roster/roster.css';
import '@/v3/ui/mini-loading.css';
import '@/v3/roster/leader/leader.css';
import '@/v3/roster/leader/edit/edit.css';
import '@/v3/roster/viewer/viewer.css';
import '@/v3/ui/campus-menu/campus-menu.css';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { calendarCookieName, isCalendarHidden } from '@/v3/roster/calendarPreference';
import { loadLeaderScope, loadRosterData, loadViewerScope, rosterFrame } from '@/v3/roster/loadRoster';
import { RosterPageClient } from '@/v3/roster/RosterPageClient';
import { requireV3User } from '@/v3/signin/gate';

// The roster is read per request for the signed-in person, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Roster' };

/**
 * The gate runs first and decides who may read anything. After it the page bar and the screen's
 * shape come from the person and the clock alone, and the Rock read streams into the roster
 * section (SPEC 14.3 C13 keeps loading.tsx as the first frame of the tap). The leader scope streams
 * alongside it: leaders get the Team grid and Member schedule once it lands. So does the viewer
 * scope: everyone else gets a read-only Team grid. `?view=team` (the Open Runsheet button) opens on it.
 */
export default async function RosterPage({ searchParams }: { searchParams?: Promise<{ view?: string | string[] }> } = {}) {
  // Before the session is read, as in the layout.
  const readAt = new Date().toISOString();
  const raw = (await searchParams)?.view;
  // A repeated ?view=team arrives as an array: the first value decides.
  const view = (Array.isArray(raw) ? raw[0] : raw) === 'team' ? ('team' as const) : undefined;
  // A signed-out person signs in and comes back to the same view.
  const user = await requireV3User(view ? '/roster?view=team' : '/roster');
  const frame = rosterFrame(user);
  const personId = Number(user.contact?.id) || null;
  const calendarHidden = personId !== null && isCalendarHidden((await cookies()).get(calendarCookieName(personId))?.value);
  return (
    <RosterPageClient
      stamp={viewerStamp(user)}
      readAt={readAt}
      version={frame.version}
      personId={personId}
      calendarHidden={calendarHidden}
      today={frame.today}
      data={loadRosterData(frame)}
      months={frame.months}
      loadedAt={frame.loadedAt}
      leader={{ scope: loadLeaderScope(), homeCampus: frame.campus }}
      viewer={{ scope: loadViewerScope(), homeCampus: frame.campus }}
      view={view}
    />
  );
}
