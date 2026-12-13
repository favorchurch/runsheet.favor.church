'use client';

import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import type { EditorServices } from '@/v3/editor/types';
import type { MenuItem } from '@/v3/ui';
import type { WorkspaceChanges, WorkspaceSong } from '@/v3/workspace/types';
import { OfflineWorkspace } from './OfflineWorkspace';
import { createServerBindings } from './serverBindings';
import type { OfflineIdentity } from './types';

// Rock lookups for the activity editor, loaded on first use. Both authorize the caller on the server.
const EDITOR_SERVICES: EditorServices = {
  searchPeople: async (query) => {
    const { searchRockPeople } = await import('@/server-actions/searchRockPeople');
    return (await searchRockPeople(query)).map((person) => ({
      id: person.id,
      name: person.name,
    }));
  },
  searchSongs: async (query) => {
    const { rockSearchSongs } = await import('@/server-actions/rockSearchSongs');
    const result = await rockSearchSongs(query);
    if (!result.success) throw new Error(result.error ?? 'Song search failed.');
    return result.songs.map((song) => ({
      id: song.id,
      title: song.cleanTitle,
    }));
  },
};

/**
 * Drop-in for the route's ConnectedWorkspace with offline support: the same server actions, plus a
 * device copy for reading offline, offline editing and reconnect reconciliation. `identity` is the
 * signed-in person's Rock id and the runsheet's campus (the cache key).
 */
export function ConnectedOfflineWorkspace({
  plan,
  title,
  time,
  sub,
  songs,
  identity,
  moreItems,
  changes,
}: {
  plan: ServicePlan;
  title: string;
  time?: string;
  sub: string;
  songs: Record<number, WorkspaceSong[]>;
  identity: OfflineIdentity;
  moreItems?: MenuItem[];
  changes?: WorkspaceChanges;
}) {
  const router = useRouter();
  const { channelId, columns } = plan;
  const server = useMemo(
    () =>
      createServerBindings({
        channelId,
        columns,
        refresh: () => router.refresh(),
      }),
    [channelId, columns, router],
  );
  return (
    <OfflineWorkspace
      plan={plan}
      title={title}
      time={time}
      sub={sub}
      songs={songs}
      identity={identity}
      server={server}
      services={EDITOR_SERVICES}
      moreItems={moreItems}
      changes={changes}
    />
  );
}
