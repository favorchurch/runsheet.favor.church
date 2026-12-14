'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import type { ServicePlan } from '@/lib/v3/plan/types';
import {
  addActivity,
  deleteActivity,
  duplicateActivity,
  moveActivity,
  restoreActivity,
} from '@/server-actions/v3/plan/activities';
import type { EditorServices } from '@/v3/editor/types';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import { ServiceWorkspace } from './ServiceWorkspace';
import type { WorkspaceActions, WorkspaceSong } from './types';

/** "9:46 AM" in the viewer's own clock. Read after mount so the server and first paint agree. */
function useLocalTime(iso: string): string | undefined {
  const [label, setLabel] = useState<string>();
  useEffect(() => {
    const date = new Date(iso);
    setLabel(Number.isNaN(date.getTime()) ? undefined : date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));
  }, [iso]);
  return label;
}

// T11: Rock lookups for the activity editor. Both actions authorize the caller on the server. The
// editor's server actions load on first use, so the workspace loads without them until someone edits.
const EDITOR_SERVICES: EditorServices = {
  searchPeople: async (query) => {
    const { searchRockPeople } = await import('@/server-actions/searchRockPeople');
    return (await searchRockPeople(query)).map((person) => ({ id: person.id, name: person.name }));
  },
  searchSongs: async (query) => {
    const { rockSearchSongs } = await import('@/server-actions/rockSearchSongs');
    const result = await rockSearchSongs(query);
    if (!result.success) throw new Error(result.error ?? 'Song search failed.');
    return result.songs.map((song) => ({ id: song.id, title: song.cleanTitle }));
  },
};

/**
 * The service workspace on a real runsheet: binds the V3 plan actions (each one authorizes the
 * caller on the server) to this channel and reloads the plan from Rock after a structural change.
 */
export function ConnectedWorkspace({
  plan,
  title,
  time,
  sub,
  songs,
}: {
  plan: ServicePlan;
  title: string;
  time?: string;
  sub: string;
  songs: Record<number, WorkspaceSong[]>;
}) {
  const router = useRouter();
  const savedAt = useLocalTime(plan.loadedAt);
  const channelId = plan.channelId;

  const actions = useMemo<WorkspaceActions | undefined>(
    () =>
      plan.canEdit
        ? {
            addActivity: (input) => addActivity({ channelId, ...input }),
            moveActivity: (input) => moveActivity({ channelId, ...input }),
            duplicateActivity: (input) => duplicateActivity({ channelId, ...input }),
            deleteActivity: (input) => deleteActivity({ channelId, ...input }),
            restoreActivity: (input) => restoreActivity({ channelId, ...input }),
            refresh: () => router.refresh(),
          }
        : undefined,
    [plan.canEdit, channelId, router],
  );

  // T11: field saves go through saveField with rich text sanitised in the browser first.
  const { columns } = plan;
  const save = useCallback<FieldSaveTransport>(
    async (request) => {
      const { saveField } = await import('@/server-actions/v3/plan/saveField');
      return saveField(prepareSaveFieldInput({ columns }, { channelId, ...request }));
    },
    [channelId, columns],
  );
  const editing = useActivityEditing({ plan, save, songs, savedAt, services: EDITOR_SERVICES });

  return <ServiceWorkspace plan={plan} title={title} time={time} sub={sub} songs={songs} actions={actions} savedAt={savedAt} {...editing} />;
}
