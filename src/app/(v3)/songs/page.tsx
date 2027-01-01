import type { Metadata } from 'next';
import '@/v3/roster/roster.css';
import '@/v3/services/services.css';
import '@/v3/songs/library.css';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { requireV3User } from '@/v3/signin/gate';
import { SongsPageClient } from '@/v3/songs/SongsPageClient';

// The library is read for the signed-in person, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Songs' };

export default async function SongsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  // Before the session is read, as in the layout.
  const readAt = new Date().toISOString();
  // A signed-out person signs in and comes back to the same view.
  const query = new URLSearchParams(
    Object.entries((await searchParams) ?? {}).flatMap(([name, value]) => [value ?? []].flat().map((one) => [name, one])),
  ).toString();
  const user = await requireV3User(query ? `/songs?${query}` : '/songs');
  return <SongsPageClient stamp={viewerStamp(user)} readAt={readAt} />;
}
