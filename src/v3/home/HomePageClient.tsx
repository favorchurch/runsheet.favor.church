'use client';

import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { respondToAssignment } from '@/server-actions/v3/roster/rosterActions';
import type { EventAccess } from '@/v3/events/access';
import { eventEntryUi, eventPermissions } from '@/v3/events/EventEntries';
import { HomeScreen, type HomeScreenProps } from './HomeScreen';

/**
 * / in the app: Rock responses go through the server action; Try again re-reads the page; the #149
 * event entries follow this person's access. The roster, services and changes arrive as reads the
 * server is still making, each shown behind its own loading line.
 */
export function HomePageClient({
  version,
  eventAccess = null,
  ...props
}: Omit<HomeScreenProps, 'respond' | 'onReload' | 'events'> & { version: string; eventAccess?: EventAccess | null }) {
  const router = useRouter();
  const permissions = useMemo(() => eventPermissions(eventAccess), [eventAccess]);
  return (
    <HomeScreen
      key={version}
      {...props}
      events={{ permissions, ui: eventEntryUi }}
      respond={respondToAssignment}
      onReload={() => router.refresh()}
    />
  );
}
