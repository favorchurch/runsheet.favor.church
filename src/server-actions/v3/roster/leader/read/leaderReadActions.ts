'use server';

import { z } from 'zod';
import { timed } from '@/lib/perfTiming';
import { normalizeQuery } from '@/lib/v3/roster/leader/leaderRules';
import type {
  LeaderReadFailure,
  LeaderReadResult,
  LeaderScope,
  LeaderTeam,
  LookupNotice,
  PickerResult,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
import { rangeError } from '@/lib/v3/roster/rosterModel';
import { LeaderRockRefused, refusalStatus } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { loadPicker } from '@/server-actions/v3/roster/leader/read/picker';
import { loadTeamGrid } from '@/server-actions/v3/roster/leader/read/teamGrid';
import {
  findLedTeam,
  LEADER_READ_FAILED,
  resolveLeaderScope,
  signedInLeaderCandidate,
} from '@/server-actions/v3/roster/leader/scope/leaderScope';

/** One answer for a team a person does not lead and a team that does not exist. */
export const LEADER_NOT_FOUND = 'That team was not found.';
export const LEADER_INVALID = 'That request could not be read.';
const rockRefusedMessage = (call: string) => `Rock refused ${call}. Message the app's admin.`;

/** Rock refusals (401 or 403) become a refusal naming the call. Everything else is a plain read failure. */
function failureOf(error: unknown, label: string): LeaderReadFailure {
  const refused = error instanceof LeaderRockRefused ? error : null;
  if (refused) {
    console.error(`[v3-leader-roster] ${label} refused`, refused.message);
    return { ok: false, kind: 'refused', call: refused.call, status: refused.status, error: rockRefusedMessage(refused.call) };
  }
  const status = refusalStatus(error);
  console.error(`[v3-leader-roster] ${label} failed`, error instanceof Error ? error.message.slice(0, 120) : error);
  // A refusal that carries no call (a session or access read) is still a refusal.
  if (status !== null) return { ok: false, kind: 'refused', call: 'GET (unnamed Rock read)', status, error: rockRefusedMessage('a Rock read') };
  return { ok: false, kind: 'read-failed', error: LEADER_READ_FAILED };
}

/** Resolves the signed-in leader's scope, or the failure to return. */
async function withScope<T>(
  label: string,
  run: (scope: LeaderScope) => Promise<LeaderReadResult<T>>,
): Promise<LeaderReadResult<T>> {
  const who = await signedInLeaderCandidate();
  if (!who.ok) return who;
  try {
    return await run(await resolveLeaderScope(who.personId));
  } catch (error) {
    return failureOf(error, label);
  }
}

/** Resolves the scope, then the one team asked for. A team that is not led is not found. */
function withTeam<T>(
  label: string,
  groupId: number,
  run: (team: LeaderTeam, notices: LookupNotice[]) => Promise<LeaderReadResult<T>>,
): Promise<LeaderReadResult<T>> {
  return withScope(label, async (scope) => {
    const team = findLedTeam(scope, groupId);
    if (!team) return { ok: false, kind: 'not-found', error: LEADER_NOT_FOUND };
    return run(team, [...scope.degraded]);
  });
}

/**
 * The teams the signed-in person leads, per campus. A person who leads nothing
 * gets an empty scope, not an error. Runsheet edit access never makes anyone a leader.
 */
export async function getLeaderScope(): Promise<LeaderReadResult<LeaderScope>> {
  return timed('leader-scope', () => withScope('scope', async (scope) => ({ ok: true, data: scope })));
}

const gridSchema = z.object({ groupId: z.number().int().positive(), from: z.string(), to: z.string() }).strict();

/**
 * One led team's roster for `[from, to]` (campus-local dates): its positions, its
 * services and who is in each. A single date is the service view.
 */
export async function getLeaderTeamGrid(input: { groupId: number; from: string; to: string }): Promise<LeaderReadResult<TeamGrid>> {
  const parsed = gridSchema.safeParse(input);
  const invalid = parsed.success ? rangeError(parsed.data.from, parsed.data.to) : LEADER_INVALID;
  if (!parsed.success || invalid) return { ok: false, kind: 'invalid', error: invalid ?? LEADER_INVALID };
  const { groupId, from, to } = parsed.data;
  return timed('leader-team-grid', () =>
    withTeam('team grid', groupId, async (team, notices) => ({ ok: true, data: await loadTeamGrid(team, from, to, notices) })),
  );
}

const pickerSchema = z
  .object({
    groupId: z.number().int().positive(),
    locationId: z.number().int().positive(),
    scheduleId: z.number().int().positive(),
    date: z.string(),
    query: z.string().max(200).optional(),
  })
  .strict();

/**
 * Who a leader may put in one position at one service: team members first, then
 * guests found across Rock (name and campus only), each marked for blackouts and
 * overlapping assignments.
 */
export async function searchLeaderPicker(input: {
  groupId: number;
  locationId: number;
  scheduleId: number;
  date: string;
  query?: string;
}): Promise<LeaderReadResult<PickerResult>> {
  const parsed = pickerSchema.safeParse(input);
  const invalid = parsed.success ? rangeError(parsed.data.date, parsed.data.date) : LEADER_INVALID;
  if (!parsed.success || invalid) return { ok: false, kind: 'invalid', error: invalid ?? LEADER_INVALID };
  const { groupId, locationId, scheduleId, date } = parsed.data;
  const query = normalizeQuery(parsed.data.query);
  return timed('leader-picker', () =>
    withTeam('picker', groupId, async (team, notices) => {
      const result = await loadPicker(team, { locationId, scheduleId, date }, query, notices);
      // A position or service the team does not run is not found, as is a team the person does not lead.
      return result ? { ok: true, data: result } : { ok: false, kind: 'not-found', error: LEADER_NOT_FOUND };
    }),
  );
}
