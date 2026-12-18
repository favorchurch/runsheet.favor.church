import 'server-only';

import {
  CONFIRMATION_NOT_SENT,
  CONFIRMATION_NOT_SENT_SAVED,
  CONFIRMATION_REFUSED,
} from '@/lib/v3/roster/leader/write/writeMessages';
import type { LeaderWriteFailure, SavedWrite } from '@/lib/v3/roster/leader/write/writeTypes';
import { LeaderRockRefused } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { SEND_CONFIRMATION_CALL, sendConfirmationRequest } from '@/server-actions/v3/roster/leader/write/rockWrites';

/**
 * Has Rock send its confirmation request for an assignment that was just
 * written, once and never retried. Null when Rock took it. Otherwise the
 * 'confirmation-not-sent' failure: the write stays, the person was not asked,
 * and the answer says so instead of passing for success. A 401 or 403 is
 * logged as `[v3-roster-leader] refused <METHOD> <path>` and no other path is tried.
 */
export async function sendConfirmation(saved: SavedWrite): Promise<LeaderWriteFailure | null> {
  const error = (reason: 'refused' | 'failed', message: string, status?: number): LeaderWriteFailure => ({
    ok: false,
    kind: 'confirmation-not-sent',
    reason,
    call: SEND_CONFIRMATION_CALL,
    ...(status === undefined ? {} : { status }),
    saved,
    error: message,
  });
  try {
    await sendConfirmationRequest(saved.attendanceId);
    return null;
  } catch (caught) {
    if (caught instanceof LeaderRockRefused) {
      console.error(`[v3-roster-leader] refused ${caught.call}`);
      return error('refused', CONFIRMATION_REFUSED(caught.call), caught.status);
    }
    console.error('[v3-roster-leader] confirmation send failed', caught instanceof Error ? caught.message.slice(0, 120) : caught);
    return error('failed', saved.action === 'resend' ? CONFIRMATION_NOT_SENT : CONFIRMATION_NOT_SENT_SAVED);
  }
}
