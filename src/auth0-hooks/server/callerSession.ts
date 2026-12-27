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
  /** Opens the write lane. Without it the caller only reads. */
  writes?: boolean;
  /** The change this person approved: who may be sent something because of it. */
  approvedChange?: { recipients: readonly number[] };
}

/** A write or a send that this caller may not make. Thrown before the request, so nothing reached anyone. */
export class CallerRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CallerRefused';
  }
}

const callers = new AsyncLocalStorage<CallerSession>();

/**
 * Runs `work` as this person. Everything it calls reads the same session `getRockSession()` gives a signed-in browser,
 * so one access policy covers both. Writes are refused inside it unless `writes` is set, and a run started inside a
 * read lane stays in the read lane.
 */
export const runAsCaller = <T>(session: CallerSession, work: () => Promise<T>): Promise<T> => {
  const outer = callers.getStore();
  return callers.run(outer && !outer.writes ? { ...session, writes: false } : session, work);
};

/** The person this call runs as, or undefined for an ordinary request, which is known by its cookie. */
export const callerSession = (): CallerSession | undefined => callers.getStore();

/** Goes before every write. The website has no caller and passes. */
export function assertCallerMayWrite(): void {
  const caller = callers.getStore();
  if (caller && !caller.writes) throw new CallerRefused('Rock writes are not available on this path.');
}

/**
 * Goes right before every request that makes Rock send something. A caller passes only when their approved change
 * names exactly these people.
 */
export function assertCallerMaySend(recipients: readonly number[]): void {
  const caller = callers.getStore();
  if (!caller) return;
  const approved = new Set(caller.approvedChange?.recipients);
  const asked = new Set(recipients);
  if (approved.size === 0 || approved.size !== asked.size || ![...asked].every((id) => approved.has(id))) {
    throw new CallerRefused('The approved change does not name exactly who this would message, so nothing was sent.');
  }
}

/**
 * Goes before marking an assignment accepted. Rock's later reminder goes to the person assigned, so accepting the
 * caller's own assignment needs no approved list.
 */
export function assertCallerMayConfirm(personId: number): void {
  if (callers.getStore()?.personId !== personId) assertCallerMaySend([personId]);
}
