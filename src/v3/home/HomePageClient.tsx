'use client';

import { useRouter } from 'next/navigation';
import { respondToAssignment } from '@/server-actions/v3/roster/rosterActions';
import { HomeScreen, type HomeScreenProps } from './HomeScreen';

/** / in the app: Rock responses go through the server action; Try again re-reads the page. */
export function HomePageClient({ version, ...props }: Omit<HomeScreenProps, 'respond' | 'onReload'> & { version: string }) {
  const router = useRouter();
  return <HomeScreen key={version} {...props} respond={respondToAssignment} onReload={() => router.refresh()} />;
}
