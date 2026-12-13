'use client';

import { useRouter } from 'next/navigation';
import { respondToAssignment } from '@/server-actions/v3/roster/rosterActions';
import { RosterScreen, type RosterScreenProps } from './RosterScreen';

/** /roster in the app: Rock responses go through the server action; Try again re-reads the page. */
export function RosterPageClient({ version, ...props }: Omit<RosterScreenProps, 'respond' | 'onReload'> & { version: string }) {
  const router = useRouter();
  return <RosterScreen key={version} {...props} respond={respondToAssignment} onReload={() => router.refresh()} />;
}
