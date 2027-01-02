'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';
import { loadActions } from '@/v3/recovery/loadActions';
import { AccessGate, type PageRead } from '@/v3/arrival/AccessGate';
import { respondToAssignment } from '@/server-actions/v3/roster/rosterActions';
import { useShell } from '@/v3/shell/ShellContext';
import { LIVE_EDIT_SERVICES } from './leader/edit/liveServices';
import { useLeaderEditing } from './leader/LeaderWorkspace';
import { appSaves } from './leader/saves/appSaves';
import type { LeaderLoaders } from './leader/types';
import { RosterScreen, type RosterLeaderProps, type RosterScreenProps, type RosterViewerProps } from './RosterScreen';
import type { RespondFn } from './useAssignmentResponses';
import type { ViewerLoaders } from './viewer/types';

/** The leader views read through POST routes, which never wait behind a save and recheck who leads which team on every call. */
const LEADER_LOADERS: LeaderLoaders = { grid: LIVE_EDIT_SERVICES.grid, people: LIVE_EDIT_SERVICES.people };

/**
 * The Team grid reads through the server action, which rechecks which teams the person may read on
 * every call. It is imported when first called, so a leader's page never loads it.
 */
const VIEWER_LOADERS: ViewerLoaders = {
  grid: async (input) => (await loadActions(() => import('@/server-actions/v3/roster/viewer/viewerReadActions'))).getViewerTeamGrid(input),
};

type RosterPageProps = Omit<RosterScreenProps, 'respond' | 'onReload' | 'leader' | 'viewer' | 'counted'> & {
  /** Whose roster this is, for the Roster badge. */
  personId?: number | null;
  /** When the page was read. A refresh changes it; the screen stays and takes the new data in place. */
  version: string;
  /** The leader scope read, still in flight. Leaders get the views and the editor once it lands. */
  leader?: Pick<RosterLeaderProps, 'scope' | 'homeCampus'>;
  /** The viewer scope read, still in flight. Everyone who is not a leader gets the read-only Team grid once it lands. */
  viewer?: Pick<RosterViewerProps, 'scope' | 'homeCampus'>;
  /** `/roster?view=team`: open on the Team grid. */
  view?: 'team';
};

/** /roster in the app: Rock responses go through the server action; Try again re-reads the page. */
export function RosterPageClient({ readAt, ...props }: RosterPageProps & Pick<PageRead, 'readAt'>) {
  return (
    <AccessGate stamp={props.stamp} readAt={readAt}>
      <RosterPageScreen {...props} />
    </AccessGate>
  );
}

function RosterPageScreen({ leader, viewer, view, personId = null, ...props }: RosterPageProps) {
  const router = useRouter();
  const refreshCount = useShell()?.rosterCount?.refresh;
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const respond = useCallback<RespondFn>(
    async (input) => {
      try {
        return await respondToAssignment(input);
      } finally {
        // Roster was left while Rock was still answering: nothing here can correct the badge any more.
        if (!open.current) refreshCount?.();
      }
    },
    [refreshCount],
  );
  const editing = useLeaderEditing({ services: LIVE_EDIT_SERVICES });
  // Saves refresh no page themselves. The queue does it once no Team grid is on screen to be redrawn.
  useEffect(() => appSaves.setRefresh(() => router.refresh()), [router]);
  return (
    <>
      <RosterScreen
        {...props}
        // Only leaders get an editor: for everyone else the scope read leaves the views, and so every edit control, out.
        leader={leader ? { ...leader, version: props.version, loaders: LEADER_LOADERS, onEdit: editing.onEdit, initial: view ? { view } : undefined } : undefined}
        viewer={viewer ? { ...viewer, loaders: VIEWER_LOADERS, initial: view ? { view } : undefined } : undefined}
        respond={respond}
        counted={personId === null ? undefined : { personId, readAt: props.version }}
        onReload={() => router.refresh()}
      />
      {editing.sheet}
    </>
  );
}