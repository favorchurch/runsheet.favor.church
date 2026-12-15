import type { Metadata } from 'next';
import { canUserEditRunsheet } from '@/lib/permissions';
import '@/v3/home/home.css';
import { eventAccess } from '@/v3/events/access';
import { HomePageClient } from '@/v3/home/HomePageClient';
import { loadHomeSections } from '@/v3/home/loadHome';
import '@/v3/roster/roster.css';
import { loadRoster } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';

// Roster, services and changes are read per request for the signed-in person.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const user = await requireV3User('/');
  const roster = await loadRoster(user);
  const sections = await loadHomeSections({
    campus: roster.campus,
    today: roster.today,
    assignments: roster.data.state === 'ready' ? roster.data.assignments : [],
  });
  return (
    <HomePageClient
      version={roster.version}
      today={roster.today}
      campusName={roster.campusName}
      canPlan={sections.canPlan ?? canUserEditRunsheet(user)}
      roster={roster.data}
      services={sections.services}
      changes={sections.changes}
      loadedAt={roster.loadedAt}
      eventAccess={eventAccess(user)}
    />
  );
}
