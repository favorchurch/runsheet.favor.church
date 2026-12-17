import type { Metadata } from 'next';
import '@/v3/events/events.css';
import '@/v3/home/home.css';
import '@/v3/ui/mini-loading.css';
import { plannerCampuses } from '@/lib/v3/services/servicePermissions';
import { eventAccess } from '@/v3/events/access';
import { HomePageClient } from '@/v3/home/HomePageClient';
import { homeChangesSection, homeServicesSection, loadHomeList, readHomeChanges } from '@/v3/home/loadHome';
import '@/v3/roster/roster.css';
import { loadRosterData, rosterFrame } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';

// Roster, services and changes are read per request for the signed-in person.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Home' };

/**
 * The gate runs first and decides who may read anything. After it the page bar, the date line and
 * the layout come from the person and the clock alone, and the reads start together and stream into
 * their own sections (SPEC 14.3 C13 keeps loading.tsx as the first frame of the tap): Your serving
 * needs only the roster; the services need the list, the roster (the role on each row) and the
 * changes; the changes need the list. Planning rights are the same answer the services list gives
 * (the campuses the person may plan in), so the layout does not wait for the list.
 */
export default async function HomePage() {
  const user = await requireV3User('/');
  const now = new Date();
  const frame = rosterFrame(user, now);
  const roster = loadRosterData(frame);
  const list = loadHomeList({ campus: frame.campus, today: frame.today });
  const reads = list.then(readHomeChanges);
  const services = Promise.all([list, reads, roster]).then(([l, r, data]) =>
    homeServicesSection(l, r, data.state === 'ready' ? data.assignments : [], now),
  );
  const changes = Promise.all([list, reads]).then(([l, r]) => homeChangesSection(l, r, now));
  return (
    <HomePageClient
      version={frame.version}
      today={frame.today}
      campusName={frame.campusName}
      canPlan={plannerCampuses(user).length > 0}
      roster={roster}
      services={services}
      changes={changes}
      loadedAt={frame.loadedAt}
      eventAccess={eventAccess(user)}
    />
  );
}
