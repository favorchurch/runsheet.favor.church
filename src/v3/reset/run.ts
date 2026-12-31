import type { StepResetResult } from '@/lib/v3/reset/types';
import type { ResetClient } from './client';

export type Wait = (ms: number) => Promise<void>;

/** How a reset or put back ended, as far as this page knows. */
export type RunEnd =
  | { how: 'done' }
  | { how: 'differs'; activities: string[] }
  /** Nothing was written and the operation is given up: trying again starts a new one. */
  | { how: 'unchanged'; error?: string }
  /** It stands part way. `replaced`: a later reset or put back took over. */
  | { how: 'stopped'; replaced?: true; error?: string };

/** Calls in a row that did nothing (no answer, or someone else's step in the way) before it counts as stopped. */
const QUIET_LIMIT = 8;
/** `working` answers in a row with nothing more done before it counts as stopped. */
const STALL_LIMIT = 10;
const pauseOf = (quiet: number) => Math.min(quiet * 1000, 4000);

/**
 * Sends steps until the operation is over. A call without an answer is sent again: a step is safe to repeat, and
 * one still running on the server answers `busy` until it is done. `resumed`: an earlier run has written already.
 */
export async function runSteps(client: Pick<ResetClient, 'step'>, revision: number, resumed: boolean, wait: Wait): Promise<RunEnd> {
  let written = resumed;
  let quiet = 0;
  let stalled = 0;
  let done = -1;
  for (;;) {
    let answer: StepResetResult | null;
    try {
      answer = await client.step(revision);
    } catch {
      answer = null;
      // It may have been carried out.
      written = true;
    }
    if (answer?.status === 'done') return { how: 'done' };
    if (answer?.status === 'differs') return { how: 'differs', activities: answer.activities };
    if (answer?.status === 'working') {
      written = true;
      quiet = 0;
      stalled = answer.done > done ? 0 : stalled + 1;
      done = answer.done;
      if (stalled >= STALL_LIMIT) return { how: 'stopped' };
      continue;
    }
    if (answer?.status === 'stopped') {
      if (!answer.changed) return { how: 'unchanged' };
      if (answer.reason === 'replaced') return { how: 'stopped', replaced: true };
      if (answer.reason !== 'busy') return { how: 'stopped', ...(answer.reason === 'rock' ? {} : { error: answer.error }) };
    }
    if (answer?.status === 'failed' && answer.reason !== 'unavailable') {
      return written ? { how: 'stopped', error: answer.error } : { how: 'unchanged', error: answer.error };
    }
    quiet += 1;
    if (quiet >= QUIET_LIMIT) {
      if (!written && answer?.status === 'failed') return { how: 'unchanged' };
      return { how: 'stopped', ...(answer?.status === 'stopped' ? { error: answer.error } : {}) };
    }
    await wait(pauseOf(quiet));
  }
}
