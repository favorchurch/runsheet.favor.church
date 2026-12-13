import type { Metadata } from 'next';
import '@/v3/roster/roster.css';
import { loadRoster } from '@/v3/roster/loadRoster';
import { RosterPageClient } from '@/v3/roster/RosterPageClient';
import { requireV3User } from '@/v3/signin/gate';

// The roster is read per request for the signed-in person, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Roster' };

export default async function RosterPage() {
  const user = await requireV3User('/roster');
  const roster = await loadRoster(user);
  return (
    <RosterPageClient
      version={roster.version}
      today={roster.today}
      data={roster.data}
      months={roster.months}
      loadedAt={roster.loadedAt}
    />
  );
}
