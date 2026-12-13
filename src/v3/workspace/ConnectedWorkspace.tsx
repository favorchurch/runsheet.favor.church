'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import {
  addActivity,
  deleteActivity,
  duplicateActivity,
  moveActivity,
  restoreActivity,
} from '@/server-actions/v3/plan/activities';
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

  return <ServiceWorkspace plan={plan} title={title} time={time} sub={sub} songs={songs} actions={actions} savedAt={savedAt} />;
}
