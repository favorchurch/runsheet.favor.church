import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';
import type { ResolveResult } from '@/server-actions/internal/rockResolveAccess';

/** The Rock-backed session of a person who arrived with their own bearer token instead of the app's cookie. */
export interface CallerSession extends ResolveResult {
  personId: number;
  personIds: number[];
  sub?: string;
  /** The connected assistant acting for this person, as it names itself. */
  assistant?: string;
}

/** The request a caller is about to make that changes something. */
export interface CallerWrite {
  method: 'DELETE' | 'HEAD' | 'OPTIONS' | 'PATCH' | 'POST' | 'PUT';
  path: string;
}

/** A person a change would reach, and how and when. */
export interface Recipient {
  id: string;
  name: string;
  how: 'email' | 'sms' | 'invite';
  when: 'now' | 'later' | 'if it fails';
}

/** The change a person approved: who may be sent something because of it. */
export interface ApprovedChange {
  id: string;
  recipients: Recipient[];
}

/** A write or a send that this caller may not make. Thrown before the request, so nothing reached anyone. */
export class CallerRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CallerRefused';
  }
}

interface Run {
  session: CallerSession;
  writes: boolean;
  fresh: boolean;
  change?: ApprovedChange;
}

const callers = new AsyncLocalStorage<Run>();

/**
 * Runs `work` as this person. Everything it calls reads the same session `getRockSession()` gives a signed-in browser,
 * so one access policy covers both. Writes are refused inside it unless `opts.writes` is set, and only `opts` can set
 * that, `fresh`, or the approved change. A run started inside another can narrow the lane, never widen it: a read lane
 * stays a read lane, fresh reads stay on, and the outer approved change stays.
 */
export const runAsCaller = <T>(
  session: CallerSession,
  work: () => Promise<T>,
  opts: { writes?: boolean; change?: ApprovedChange; fresh?: boolean } = {},
): Promise<T> => {
  const outer = callers.getStore();
  const writes = opts.writes === true && (!outer || outer.writes);
  const fresh = opts.fresh === true || outer?.fresh === true;
  return callers.run({ session, writes, fresh, change: outer ? outer.change : opts.change }, work);
};

/** The person this call runs as, or undefined for an ordinary request, which is known by its cookie. */
export const callerSession = (): CallerSession | undefined => callers.getStore()?.session;

/** Whether this caller asked to bypass read caches and read straight from Rock. */
export const callerWantsFreshReads = (): boolean => callers.getStore()?.fresh === true;

/** Goes before every write, and is told which one. The website has no caller and passes. */
export function assertCallerMayWrite(_write: CallerWrite): void {
  const run = callers.getStore();
  if (run && !run.writes) throw new CallerRefused('Rock writes are not available on this path.');
}

/**
 * Goes right before every request that makes Rock send something. A caller passes only when their approved change
 * names exactly these people.
 */
export function assertCallerMaySend(recipients: readonly Pick<Recipient, 'id'>[]): void {
  const run = callers.getStore();
  if (!run) return;
  const approved = new Set(run.change?.recipients.map(({ id }) => String(id)));
  const asked = new Set(recipients.map(({ id }) => String(id)));
  if (approved.size === 0 || approved.size !== asked.size || ![...asked].every((id) => approved.has(id))) {
    throw new CallerRefused('The approved change does not name exactly who this would message, so nothing was sent.');
  }
}

/**
 * Goes before marking an assignment accepted. Rock's later reminder goes to the person assigned, so accepting the
 * caller's own assignment needs no approved list.
 */
export function assertCallerMayConfirm(personId: number): void {
  if (callerSession()?.personId !== personId) assertCallerMaySend([{ id: String(personId) }]);
}
