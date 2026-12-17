'use client';

import { useRouter } from 'next/navigation';
import { getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { respondToAssignment } from '@/server-actions/v3/roster/rosterActions';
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
  /** The leader scope read, still in flight; the picker hook is wired by the leader edit work. */
  leader?: Pick<RosterLeaderProps, 'scope' | 'homeCampus' | 'onEdit'>;
}) {
  const router = useRouter();
  return (
    <RosterScreen
      key={version}
      {...props}
      leader={leader ? { ...leader, loaders: LEADER_LOADERS } : undefined}
      respond={respondToAssignment}
      onReload={() => router.refresh()}
    />
  );
}
