'use client';

import { useMemo } from 'react';
import type { EventAccess } from '@/v3/events/access';
import { eventEntryUi, eventPermissions } from '@/v3/events/EventEntries';
import { useFilterAddressSync } from './filter/FilterLine';
import { ServicesScreen, type ServicesScreenProps } from './ServicesScreen';

/** /services in the app: the screen plus the #149 event entries for this person's access. */
export function ServicesPageClient({
  eventAccess,
  ...props
}: Omit<ServicesScreenProps, 'events'> & { eventAccess: EventAccess | null }) {
  useFilterAddressSync();
  const permissions = useMemo(() => eventPermissions(eventAccess), [eventAccess]);
  return <ServicesScreen {...props} events={{ permissions, ui: eventEntryUi }} />;
}
