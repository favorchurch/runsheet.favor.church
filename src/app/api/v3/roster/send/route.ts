import { z } from 'zod';
import {
  assignLeaderPerson,
  markLeaderAssignmentAccepted,
  moveLeaderAssignment,
  removeLeaderAssignment,
  resendLeaderConfirmation,
} from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { leaderPost } from '../leaderPost';

export const dynamic = 'force-dynamic';
/** The changes run one after another, each with several Rock calls. */
export const maxDuration = 60;

/** The same write functions the server actions are. Each validates its own request and checks who is asking. */
const WRITES = {
  assign: assignLeaderPerson,
  remove: removeLeaderAssignment,
  move: moveLeaderAssignment,
  resend: resendLeaderConfirmation,
  'mark-accepted': markLeaderAssignmentAccepted,
} as const;

const schema = z
  .object({
    changes: z
      .array(z.object({ action: z.enum(['assign', 'remove', 'move', 'resend', 'mark-accepted']), request: z.record(z.unknown()) }).strict())
      .min(1)
      .max(50),
  })
  .strict();

/**
 * The changes a leaving page had not sent yet, in one keepalive POST: each is written in the order
 * made, under the request id it was made with. The answer matters only if the page is still there.
 */
export function POST(request: Request) {
  return leaderPost(request, async (body) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) return { ok: false, kind: 'invalid', error: 'Invalid request.' };
    const results: unknown[] = [];
    for (const change of parsed.data.changes) {
      const write = WRITES[change.action] as (input: unknown) => Promise<unknown>;
      try {
        results.push(await write(change.request));
      } catch (error) {
        // One change failing outright never stops the ones after it. Null reads as no answer.
        console.error('[v3-roster-leader] leaving send failed', error instanceof Error ? error.message.slice(0, 120) : error);
        results.push(null);
      }
    }
    return { ok: true, results };
  });
}
