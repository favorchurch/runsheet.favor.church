'use client';

import { useMemo } from 'react';
import { AccessGate, type PageRead } from '@/v3/arrival/AccessGate';
import type { EventAccess } from '@/v3/events/access';
import { eventEntryUi, eventPermissions } from '@/v3/events/EventEntries';
import { useFilterAddressSync } from './filter/FilterLine';
import { ServicesScreen, type ServicesScreenProps } from './ServicesScreen';

type ServicesPageProps = Omit<ServicesScreenProps, 'events'> & { eventAccess: EventAccess | null };

/** /services in the app: the screen plus the #149 event entries for this person's access. */
export function ServicesPageClient({ stamp, readAt, ...props }: ServicesPageProps & PageRead) {
  return (
    <AccessGate stamp={stamp} readAt={readAt}>
      <ServicesPageScreen {...props} />
    </AccessGate>
  );
}

function ServicesPageScreen({ eventAccess, ...props }: ServicesPageProps) {
  useFilterAddressSync();
  const permissions = useMemo(() => eventPermissions(eventAccess), [eventAccess]);
  return <ServicesScreen {...props} events={{ permissions, ui: eventEntryUi }} />;
}
