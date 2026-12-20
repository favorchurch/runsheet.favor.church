'use server';

import { z } from 'zod';
import { timed } from '@/lib/perfTiming';
import { windowError } from '@/lib/v3/roster/leader/leaderRules';
import type { LeaderReadFailure, LeaderReadResult, LookupNotice, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import type { ViewerScope, ViewerTeam } from '@/lib/v3/roster/viewer/viewerTypes';
import { LeaderRockRefused, refusedFailure } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { loadTeamGrid } from '@/server-actions/v3/roster/leader/read/teamGrid';
import { LEADER_READ_FAILED, signedInLeaderCandidate } from '@/server-actions/v3/roster/leader/scope/leaderScope';
import { resolveViewerScope, resolveViewerTeam } from '@/server-actions/v3/roster/viewer/viewerScope';

/** One answer for a team the person may not read and a team that does not exist. */
const VIEWER_NOT_FOUND = 'That team was not found.';
const VIEWER_INVALID = 'That request could not be read.';

/** A Rock refusal (401 or 403) becomes a refusal naming the call. Everything else is a plain read failure. */
function failureOf(error: unknown, label: string): LeaderReadFailure {
  if (error instanceof LeaderRockRefused) {
    console.error(`[v3-viewer-roster] ${label} refused`, error.message);
    return refusedFailure(error.call, error.status);
  }
  console.error(`[v3-viewer-roster] ${label} failed`, error instanceof Error ? error.message.slice(0, 120) : error);
  return { ok: false, kind: 'read-failed', error: LEADER_READ_FAILED };
}

/**
 * What the signed-in person is to the roster, and every team they may read.
 * Viewer teams are their active GroupType 23 memberships in any role. A staff
 * member also reads every team at their own campus. A person who leads a team
 * is reported as kind 'leader' and keeps the leader path. Nobody gets a write
 * from this: the leader write actions decide leadership on their own.
 */
export async function getViewerScope(): Promise<LeaderReadResult<ViewerScope>> {
  return timed('viewer-scope', async () => {
    const who = await signedInLeaderCandidate();
    if (!who.ok) return who;
    try {
      return { ok: true, data: await resolveViewerScope(who.personId) };
    } catch (error) {
      return failureOf(error, 'scope');
    }
  });
}

const gridSchema = z.object({ groupId: z.number().int().positive(), from: z.string(), to: z.string() }).strict();

/**
 * One readable team's roster for `[from, to]` (campus-local dates), with
 * initials and a photo flag on every person. Any window is allowed, past or
 * future, up to the same limit as the leader read. A team the person may not
 * read gets the same answer as a team that does not exist.
 */
export async function getViewerTeamGrid(input: { groupId: number; from: string; to: string }): Promise<LeaderReadResult<TeamGrid>> {
  const parsed = gridSchema.safeParse(input);
  const invalid = parsed.success ? windowError(parsed.data.from, parsed.data.to) : VIEWER_INVALID;
  if (!parsed.success || invalid) return { ok: false, kind: 'invalid', error: invalid ?? VIEWER_INVALID };
  const { groupId, from, to } = parsed.data;
  return timed('viewer-team-grid', async () => {
    const who = await signedInLeaderCandidate();
    if (!who.ok) return who;
    try {
      const found = await resolveViewerTeam(who.personId, groupId);
      if (!found) return { ok: false, kind: 'not-found', error: VIEWER_NOT_FOUND };
      const notices: LookupNotice[] = [...found.degraded];
      return { ok: true, data: await loadTeamGrid(plainTeam(found.team), from, to, notices, { photos: true }) };
    } catch (error) {
      return failureOf(error, 'team grid');
    }
  });
}

/** The leader grid's team shape, without the viewer's own marks. */
function plainTeam({ groupId, name, campus, timeZone }: ViewerTeam) {
  return { groupId, name, campus, timeZone };
}
