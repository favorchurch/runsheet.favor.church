import 'server-only';

/*
 * The rule for a wait on Redis that a paused process cut short. Vercel pauses an instance between requests.
 */

/**
 * How late a timeout timer must fire (now minus due time) before we treat it as
 * a paused process rather than normal event-loop jitter. After a pause Node can
 * run a due timer before it reads the socket, or read the socket first: either
 * can come first.
 */
export const PAUSE_LATENESS_MS = 250;
/**
 * Fixed extra wait given once per command after its timeout timer fires clearly
 * late, so a reply that arrived while the process was paused can be read before
 * marking Redis silent.
 */
const PAUSE_EXTRA_WAIT_MS = 500;

export type WaitOutcome<T> =
  | { status: 'answered'; value: T }
  | { status: 'answered-after-pause'; value: T }
  | { status: 'rejected'; error: unknown }
  | { status: 'paused-again' }
  | { status: 'timed-out' };

function raceTimer(ms: number): { promise: Promise<{ late: boolean }>; cancel: () => void } {
  const dueAt = Date.now() + ms;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<{ late: boolean }>((resolve) => {
    timer = setTimeout(() => {
      resolve({ late: Date.now() - dueAt >= PAUSE_LATENESS_MS });
    }, ms);
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

/**
 * Wait for `pending` up to `timeoutMs`. If the timer fires clearly late, wait
 * one fixed extra moment (`PAUSE_EXTRA_WAIT_MS`) for the same promise before
 * giving up. If that second timer also fires clearly late, return
 * `paused-again` so callers do not mark Redis silent when nothing was learned.
 */
export async function waitWithPauseGrace<T>(pending: Promise<T>, timeoutMs: number): Promise<WaitOutcome<T>> {
  const settled = Promise.resolve(pending).then(
    (value): WaitOutcome<T> => ({ status: 'answered', value }),
    (error): WaitOutcome<T> => ({ status: 'rejected', error }),
  );
  const firstTimer = raceTimer(timeoutMs);
  const first = await Promise.race([settled, firstTimer.promise]);
  firstTimer.cancel();
  if ('status' in first) return first;
  if (!first.late) return { status: 'timed-out' };

  const extraTimer = raceTimer(PAUSE_EXTRA_WAIT_MS);
  const second = await Promise.race([settled, extraTimer.promise]);
  extraTimer.cancel();
  if ('status' in second) {
    return second.status === 'answered'
      ? { status: 'answered-after-pause', value: second.value }
      : second;
  }
  return second.late ? { status: 'paused-again' } : { status: 'timed-out' };
}
