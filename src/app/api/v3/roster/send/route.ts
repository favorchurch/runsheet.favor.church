import { z } from 'zod';
import { LEAVING_SEND_MAX } from '@/lib/v3/roster/leader/write/writeRules';
import { getLeaderTeamGrid } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import {
  assignLeaderPerson,
  markLeaderAssignmentAccepted,
  moveLeaderAssignment,
  removeLeaderAssignment,
  resendLeaderConfirmation,
} from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { leaderPost } from '../leaderPost';

export const dynamic = 'force-dynamic';
/** A request's changes run one after another, each with several Rock calls. */
export const maxDuration = 60;

/** The same write functions the server actions are. Each validates its own request and checks who is asking. */
const WRITES = {
  assign: assignLeaderPerson,
  remove: removeLeaderAssignment,
  move: moveLeaderAssignment,
  resend: resendLeaderConfirmation,
  'mark-accepted': markLeaderAssignmentAccepted,
} as const;

const change = z
  .object({
    action: z.enum(['assign', 'remove', 'move', 'resend', 'mark-accepted']),
    request: z.record(z.unknown()),
    /** An earlier change to the same person or cell was still unanswered when this one left. */
    follows: z.literal(true).optional(),
    /** A removal it follows that Rock would not refuse it for: the entry to see gone before writing. */
    awaits: z.object({ groupId: z.number().int(), attendanceId: z.number().int(), date: z.string() }).strict().optional(),
  })
  .strict();
const schema = z.object({ changes: z.array(change).min(1).max(LEAVING_SEND_MAX) }).strict();

/** The refusals a change can get only because the one it follows has not landed yet. */
const NOT_LANDED = new Set(['duplicate', 'stale', 'not-found', 'conflict']);
/** How long, over the whole request, such a change is waited for or asked again, and how often. */
const RETRY_FOR_MS = 20_000;
const RETRY_EVERY_MS = 1_000;
/** No waiting past this point of the request, so the writes still to come fit inside maxDuration. */
const RETRY_UNTIL_MS = 40_000;

const pause = () => new Promise((resolve) => setTimeout(resolve, RETRY_EVERY_MS));

/** Whether Rock no longer shows the entry. The read is the grid's own, with its checks. */
async function isGone({ groupId, attendanceId, date }: NonNullable<z.infer<typeof change>['awaits']>): Promise<boolean> {
  const read = await getLeaderTeamGrid({ groupId, from: date, to: date }).catch(() => null);
  if (!read?.ok) return false;
  return !read.data.occurrences.some((o) => o.cells.some((c) => c.occupants.some((p) => p.attendanceId === attendanceId)));
}

/** One write, exactly as it was asked. Null reads as no answer. */
async function writeChange({ action, request }: z.infer<typeof change>): Promise<{ kind?: string } | null> {
  const write = WRITES[action] as (input: unknown) => Promise<{ kind?: string }>;
  try {
    return await write(request);
  } catch (error) {
    // One change failing outright never stops the ones after it.
    console.error('[v3-roster-leader] leaving send failed', error instanceof Error ? error.message.slice(0, 120) : error);
    return null;
  }
}

/**
 * Changes a leaving page had not sent yet, in one keepalive POST: each is written under the request
 * id it was made with. Those that follow an unfinished change are written last, and asked again for
 * a short time while Rock does not show that change yet. The answer, in the order asked, matters
 * only if the page is still there.
 */
export function POST(request: Request) {
  return leaderPost(request, async (body) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) return { ok: false, kind: 'invalid', error: 'Invalid request.' };
    const startedAt = Date.now();
    const { changes } = parsed.data;
    const results: unknown[] = new Array(changes.length);
    for (const [i, asked] of changes.entries()) if (!asked.follows) results[i] = await writeChange(asked);
    const until = Math.min(Date.now() + RETRY_FOR_MS, startedAt + RETRY_UNTIL_MS);
    for (const [i, asked] of changes.entries()) {
      if (!asked.follows) continue;
      while (asked.awaits && Date.now() < until && !(await isGone(asked.awaits))) await pause();
      let result = await writeChange(asked);
      while (NOT_LANDED.has(result?.kind ?? '') && Date.now() < until) {
        await pause();
        result = await writeChange(asked);
      }
      results[i] = result;
    }
    return { ok: true, results };
  });
}
