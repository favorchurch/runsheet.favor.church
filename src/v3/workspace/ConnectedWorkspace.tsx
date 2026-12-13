'use client';

import { ClockIcon } from '@heroicons/react/24/outline';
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
// T12: change awareness, presence and version history on the real route.
import { PresenceAvatars, useServiceUpdates } from '@/v3/awareness';
import { awarenessClient } from '@/v3/awareness/client';
import { VersionHistory } from '@/v3/history';
import { historyClient } from '@/v3/history/client';
import { Toast, type MenuItem } from '@/v3/ui';
// end T12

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

  // T12: poll for others' changes and presence while open; a landed change reloads the plan.
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const awareness = useServiceUpdates({
    channelId,
    activities: plan.activities,
    client: awarenessClient,
    onRemoteChange: router.refresh,
    editingItemId,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const moreItems = useMemo<MenuItem[]>(
    () => [{ id: 'history', label: 'Version history', icon: <ClockIcon aria-hidden="true" className="v3-ic" />, onSelect: () => setHistoryOpen(true) }],
    [],
  );
  // end T12

  return (
    <>
      <ServiceWorkspace
        plan={plan}
        title={title}
        time={time}
        sub={sub}
        songs={songs}
        actions={actions}
        savedAt={savedAt}
        // T12
        changes={awareness.changes}
        flash={awareness.flash}
        editing={awareness.editing}
        onEditingChange={setEditingItemId}
        headerTools={<PresenceAvatars people={awareness.others} />}
        moreItems={moreItems}
        // end T12
      />
      {/* T12 */}
      {awareness.toast ? <Toast>{awareness.toast}</Toast> : null}
      <VersionHistory open={historyOpen} onClose={() => setHistoryOpen(false)} plan={plan} client={historyClient} onRestored={router.refresh} />
      {/* end T12 */}
    </>
  );
}
