import type { Metadata } from 'next';
import { canUserEditRunsheet } from '@/lib/permissions';
import '@/v3/home/home.css';
import { HomePageClient } from '@/v3/home/HomePageClient';
import type { HomeChange, HomeService, SectionData } from '@/v3/home/types';
import '@/v3/roster/roster.css';
import { loadRoster } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';

// Roster, services and changes are read per request for the signed-in person.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const user = await requireV3User('/');
  const roster = await loadRoster(user);
  // listServices (T6) and getUnseen (T4) feed these once this task is restacked onto them.
  const services: SectionData<HomeService> = { state: 'error' };
  const changes: SectionData<HomeChange> = { state: 'error' };
  return (
    <HomePageClient
      version={roster.version}
      today={roster.today}
      campusName={roster.campusName}
      canPlan={canUserEditRunsheet(user)}
      roster={roster.data}
      services={services}
      changes={changes}
      loadedAt={roster.loadedAt}
    />
  );
}
