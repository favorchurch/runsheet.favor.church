import type { LeaderWriteData, LeaderWriteResult } from '@/lib/v3/roster/leader/write/writeTypes';
import { WRITE_REQUEST_ID_REUSED } from '@/lib/v3/roster/leader/write/writeMessages';

/** How long a finished request is remembered. A retry after this runs as a new request. */
export const IDEMPOTENCY_TTL_MS = 10 * 60_000;
export const IDEMPOTENCY_MAX_ENTRIES = 500;

interface Entry {
  fingerprint: string;
  expires: number;
  result: Promise<LeaderWriteResult<LeaderWriteData>>;
}

/**
 * Requests this server instance has answered or is answering, by leader,
 * action and client request id. Only successes are kept, and a request whose
 * write applied but whose confirmation request did not go out: a failed
 * request (a refusal, a lost response) must be able to run again under the same id.
 * A second instance does not see this, so the writes also guard themselves
 * from Rock's own state (a person in the cell is refused as a duplicate).
 */
const entries = new Map<string, Entry>();

export function clearIdempotencyForTests(): void {
  entries.clear();
}

function prune(now: number): void {
  for (const [key, entry] of entries) if (entry.expires <= now) entries.delete(key);
  while (entries.size > IDEMPOTENCY_MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/**
 * Runs `run` once per client request id. A repeat with the same fingerprint, whether the
 * first is still running or finished, gets the first result and `replayed: true`,
 * and never reaches Rock. The same id with a different fingerprint is refused.
 */
export async function runOnce<T extends LeaderWriteData>(
  leaderId: number,
  action: string,
  clientRequestId: string,
  fingerprint: string,
  run: () => Promise<LeaderWriteResult<T>>,
): Promise<LeaderWriteResult<T>> {
  const now = Date.now();
  prune(now);
  const key = `${leaderId}:${action}:${clientRequestId}`;
  const seen = entries.get(key);
  if (seen) {
    if (seen.fingerprint !== fingerprint) return { ok: false, kind: 'invalid', error: WRITE_REQUEST_ID_REUSED };
    const first = (await seen.result) as LeaderWriteResult<T>;
    return first.ok ? { ...first, replayed: true } : first;
  }
  const result = run();
  entries.set(key, { fingerprint, expires: now + IDEMPOTENCY_TTL_MS, result });
  const forget = () => {
    if (entries.get(key)?.result === result) entries.delete(key);
  };
  try {
    const finished = await result;
    // A confirmation that did not go out follows a write that applied: the same id answers the same, and never writes or sends again.
    if (!finished.ok && finished.kind !== 'confirmation-not-sent') forget();
    return finished;
  } catch (error) {
    forget();
    throw error;
  }
}
