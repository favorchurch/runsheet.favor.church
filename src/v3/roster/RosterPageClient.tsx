'use client';

import { useRouter } from 'next/navigation';
import { getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { respondToAssignment } from '@/server-actions/v3/roster/rosterActions';
import { LIVE_EDIT_SERVICES } from './leader/edit/liveServices';
import { useLeaderEditing } from './leader/LeaderWorkspace';
import type { LeaderLoaders } from './leader/types';
import { RosterScreen, type RosterLeaderProps, type RosterScreenProps } from './RosterScreen';

/** The leader views read through the server actions, which recheck who leads which team on every call. */
const LEADER_LOADERS: LeaderLoaders = { grid: getLeaderTeamGrid, people: searchLeaderPicker };

/** /roster in the app: Rock responses go through the server action; Try again re-reads the page. */
export function RosterPageClient({
  version,
  leader,
  ...props
}: Omit<RosterScreenProps, 'respond' | 'onReload' | 'leader'> & {
  version: string;
  /** The leader scope read, still in flight. Leaders get the views and the editor once it lands. */
  leader?: Pick<RosterLeaderProps, 'scope' | 'homeCampus'>;
}) {
  const router = useRouter();
  const editing = useLeaderEditing({ services: LIVE_EDIT_SERVICES });
  return (
    <>
      <RosterScreen
        key={version}
        {...props}
        // Only leaders get an editor: for everyone else the scope read leaves the views, and so every edit control, out.
        leader={leader ? { ...leader, loaders: LEADER_LOADERS, onEdit: editing.onEdit } : undefined}
        respond={respondToAssignment}
        onReload={() => router.refresh()}
      />
      {editing.sheet}
    </>
  );
}
