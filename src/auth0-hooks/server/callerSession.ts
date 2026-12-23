import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';
import type { ResolveResult } from '@/server-actions/internal/rockResolveAccess';

/** The Rock-backed session of a person who arrived with their own bearer token instead of the app's cookie. */
export interface CallerSession extends ResolveResult {
  personId: number;
  personIds: number[];
}

const callers = new AsyncLocalStorage<CallerSession>();

/**
 * Runs `work` as this person. Everything it calls reads the same session `getRockSession()` gives a signed-in browser,
 * so one access policy covers both. Rock writes are refused inside it (see rockFetch): this path only reads.
 */
export const runAsCaller = <T>(session: CallerSession, work: () => Promise<T>): Promise<T> => callers.run(session, work);

/** The person this call runs as, or undefined for an ordinary request, which is known by its cookie. */
export const callerSession = (): CallerSession | undefined => callers.getStore();
