'use server';

import { assembleRosterAssignments } from '@/server-actions/internal/rosterAssignments';
import { fetchRosterOccupants } from '@/server-actions/internal/rockRosterQueries';

export interface RosterRoleAssignment {
  roleTitle: string;
  /** The Rock team (group) this role is rostered in. */
  groupId: number;
  /** The role's slots for this service (Rock Location ids), as already read for the occupants. */
  locationIds: number[];
  people: { personId: number; name: string; initials?: string; hasPhoto?: boolean }[];
}

export interface RockRosterAssignmentsResult {
  success: boolean;
  /**
   * True when this runsheet is one Rock is supposed to roster (an MNL service).
   * `rockManaged && !linked` is the "Rock owns this runsheet but has no roster
   * for it" case — the card is hidden and no `Roster:` rows are attached.
   * `!rockManaged` is BNE/SEL, which keep the free-text card they always had.
   */
  rockManaged: boolean;
  linked: boolean;
  scheduleId: number | null;
  isoDate: string | null;
  roles: RosterRoleAssignment[];
  error?: string;
}

/**
 * Who Rock has on this runsheet's roster roles, read live. The runsheet itself (getServicePlan) takes
 * them from a shared copy, at most 30 seconds old when the server answers: v3/internal/rosterCache.ts.
 */
export async function rockGetRosterAssignments(channelName: string): Promise<RockRosterAssignmentsResult> {
  return assembleRosterAssignments(channelName, fetchRosterOccupants);
}
