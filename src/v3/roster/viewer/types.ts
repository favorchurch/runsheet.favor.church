import type { LeaderReadResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import type { ViewerScope, ViewerTeam } from '@/lib/v3/roster/viewer/viewerTypes';
import type { LeaderTeam } from '../leader/types';

export type { ViewerScope, ViewerTeam };

/** The two Roster views a viewer has: their own assignments, and the read-only Team grid. */
export type ViewerView = 'mine' | 'team';

/** The read the Team grid makes. The app passes the server action, fixtures pass a fake. */
export interface ViewerLoaders {
  grid(input: { groupId: number; from: string; to: string }): Promise<LeaderReadResult<TeamGrid>>;
}

/** Fixtures and the landing link: start the viewer views in a given state. */
export interface ViewerInitial {
  view?: ViewerView;
  campus?: LeaderTeam['campus'];
  groupId?: number;
  /** Windows from today: -1 is the six weeks before the current window, 1 the six weeks after it. */
  offset?: number;
}

/**
 * Where a person's picture comes from. The app uses the signed-in photo route. `from` is the first
 * day of the window on screen, so the server checks the pictures against that window.
 */
export type PhotoSrc = (groupId: number, personId: number, from?: string) => string;
