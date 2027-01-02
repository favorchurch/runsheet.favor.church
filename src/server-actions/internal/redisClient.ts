/**
 * Lazy, fault-tolerant Redis client shared by the caches, the locks and the assistant connector.
 *
 * Redis is OPTIONAL: with REDIS_URL unset the app uses its in-memory caches and locks.
 *
 * No request waits long for Redis. A command waits for the first connection, and then for its answer, for
 * REDIS_TIMEOUT_MS at most, and answers `null` after that. The first command that gets no answer makes every later
 * one return at once, until Redis answers a PING in time again. A connection that stays silent is replaced after
 * REPLACE_AFTER_MS, in the background. A command that timed out may still have reached Redis.
 */
import 'server-only';

import { REDIS_TIMEOUT_MS, REDIS_URL } from '@/constants/server';
import { createClient } from 'redis';
import { PAUSE_LATENESS_MS, waitWithPauseGrace } from '@/server-actions/internal/pauseGrace';

let client: ReturnType<typeof createClient> | null = null;
let outageReported = false;

// Do not log error messages or URLs: Redis connection errors can contain credentials.
function reportOutage(error?: unknown): void {
  if (outageReported) return;
  outageReported = true;
  console.error('[redis] unavailable; caches are off and some saves are refused:', codeOf(error));
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : 'unavailable';
}
/** Set once connecting proved too slow, so that an outage costs that wait once and not for every command. */
let connectWindowFailed = false;
/** Set when a command got no answer in time. Commands are skipped until Redis answers in time again. */
let unanswered = false;
/** How long a connection may be down or silent before a new one replaces it. */
const REPLACE_AFTER_MS = 5_000;
/** When the current connection is replaced. 0 while it works. */
let replaceAt = 0;
/** The in-flight (or most recently settled) initial `connect()`, shared so concurrent callers await the same attempt instead of racing separate ones. Always resolves (never rejects) — failure is reported via the `client = null` reset below, not via this promise. */
let connecting: Promise<void> | null = null;

/** Redis finished its handshake, or answered a `PING` in time. */
function markWorking(c: typeof client): void {
  if (client !== c) return;
  outageReported = false;
  unanswered = false;
  replaceAt = 0;
}

/**
 * Redis has answered on this connection, but maybe too late again, so a slow Redis would cost the next
 * command the whole limit. Commands go through once a `PING` is answered in time (including right after
 * a pause wake-up inside `PAUSE_EXTRA_WAIT_MS`).
 *
 * `replaceAt` is still armed here because `probe` only runs when Redis already failed an on-time check
 * before any pause; if a pause then lasts past `REPLACE_AFTER_MS`, the next caller still replaces that
 * connection. A pause on a healthy connection never sets `replaceAt`.
 */
function probe(c: NonNullable<typeof client>): void {
  if (client !== c) return;
  replaceAt = Date.now() + REPLACE_AFTER_MS;
  const ping = c.sendCommand(['PING']);
  void waitWithPauseGrace(ping, REDIS_TIMEOUT_MS).then((outcome) => {
    if (client !== c || !unanswered) return;
    if (outcome.status === 'answered' || outcome.status === 'answered-after-pause') {
      markWorking(c);
    } else if (outcome.status === 'timed-out' || outcome.status === 'paused-again') {
      ping.then(() => {
        if (client === c && unanswered) probe(c);
      }, () => undefined);
    }
  });
}

/**
 * This connection is down, or did not answer in time. The `redis` package reconnects after a closed
 * socket, but it waits without a limit on one that is open and silent, also during its handshake.
 */
function markFailing(c: typeof client): void {
  if (client === c && replaceAt === 0) replaceAt = Date.now() + REPLACE_AFTER_MS;
}

function openClient(): NonNullable<typeof client> {
  // The package's own queue is off: a command given to it just as the connection drops can take the first answer of
  // the next connection's handshake for its own, and a claim would read "OK" without a lock in Redis.
  const newClient = createClient({ url: REDIS_URL, disableOfflineQueue: true });
  client = newClient;
  newClient.on('error', (err) => {
    if (client === newClient) reportOutage(err);
  });
  newClient.on('ready', () => {
    if (client === newClient) sendWaiting(newClient);
    if (unanswered) probe(newClient);
    else markWorking(newClient);
  });
  const attempt = newClient.connect().then(
    () => undefined,
    (err) => {
      if (client !== newClient) return;
      reportOutage(err);
      client = null;
      connecting = null;
    }
  );
  connecting = attempt;
  return newClient;
}

function getClient() {
  if (!REDIS_URL) return null;
  if (!client) {
    // A fresh client gets a fresh window: never inherit a previous window's verdict.
    connectWindowFailed = false;
    unanswered = false;
    replaceAt = 0;
    openClient();
  } else if (replaceAt > 0 && Date.now() >= replaceAt) {
    // In the background: `connectWindowFailed` keeps callers from waiting for the new connection.
    const failing = client;
    connectWindowFailed = true;
    replaceAt = Date.now() + REPLACE_AFTER_MS;
    openClient();
    if (failing.isOpen) failing.destroy();
  }
  return client;
}

/** True when a REDIS_URL is configured; callers use this to pick Redis vs. in-memory paths. */
export function isRedisEnabled(): boolean {
  return Boolean(REDIS_URL);
}

/** Close the lazy client after a one-shot CLI finishes; web workers keep it open. */
export function closeRedisClient(): void {
  const current = client;
  client = null;
  connecting = null;
  connectWindowFailed = false;
  unanswered = false;
  replaceAt = 0;
  outageReported = false;
  waiting.length = 0;
  if (current?.isOpen) current.destroy();
}

type ReadyState = 'ready' | 'failed' | 'paused';

/**
 * Wait out the client's initial connect window, bounded by `REDIS_TIMEOUT_MS`
 * so a genuine outage (connect hangs or fails) still degrades to a cache miss
 * rather than hanging the caller. Once a client has connected once, `isReady`
 * short-circuits this on every later call — this only ever waits during the
 * cold-start window.
 *
 * A sustained outage pays that bound ONCE, not once per command: the first
 * timeout sets `connectWindowFailed` and every later call short-circuits. Note
 * the ORDER below — `c.isReady` is tested BEFORE the flag, so a client that
 * becomes ready after a slow connect still works. The flag can only
 * short-circuit a window that has already proved slow; it can never wedge a
 * healthy client.
 */
async function waitUntilReady(c: NonNullable<ReturnType<typeof getClient>>): Promise<ReadyState> {
  if (c.isReady) return 'ready';
  if (!connecting || connectWindowFailed) return 'failed';
  const outcome = await waitWithPauseGrace(connecting, REDIS_TIMEOUT_MS);
  if (outcome.status === 'paused-again') return 'paused';
  if (outcome.status === 'timed-out') {
    if (client === c) {
      connectWindowFailed = true;
      reportOutage();
    }
    return 'failed';
  }
  // `connecting` always resolves (see its `.then` above), whether the real
  // connect succeeded or failed, so the only trustworthy signal of success is
  // `isReady` itself — re-checked here rather than assumed from `outcome`.
  return outcome.status !== 'rejected' && c.isReady ? 'ready' : 'failed';
}

/** Commands that must still reach Redis, oldest first, while there is no connection for them. */
const waiting: Array<{ command: string[]; tries: number }> = [];
const WAITING_LIMIT = 500;
const SEND_TRIES = 3;

/** Nobody waits for it. It goes out on this connection, or first thing on the next one. */
function sendLater(c: NonNullable<typeof client>, command: Array<string | number>, tries = 0): void {
  const entry = { command: command.map(String), tries: tries + 1 };
  if (!c.isReady) {
    if (waiting.length < WAITING_LIMIT) waiting.push(entry);
    else console.warn('[redis] too many commands wait for a connection; dropped:', entry.command[0]);
    return;
  }
  c.sendCommand(entry.command).catch(() => {
    if (entry.tries < SEND_TRIES && client) sendLater(client, entry.command, entry.tries);
  });
}

function sendWaiting(c: NonNullable<typeof client>): void {
  for (const { command, tries } of waiting.splice(0)) sendLater(c, command, tries - 1);
}

export interface RedisCommandOptions {
  /** The longest wait for the answer, `REDIS_TIMEOUT_MS` by default. */
  timeoutMs?: number;
  /**
   * For a command that finishes or undoes work: a lock release, an "already sent" mark, a stored result. While Redis
   * is being skipped it is still written to the open connection, or kept for the next one while there is none.
   * Nobody waits for it, and the caller gets `available: false` at once. Never for a claim: a claim that lands later holds a lock nobody knows of.
   */
  mustArrive?: boolean;
  /**
   * For a claim: the command that gives it back, checked by its token. It is written to the same connection when the
   * claim got no answer in time, or its answer was read `PAUSE_LATENESS_MS` or more after the limit (its lease may
   * have expired). Redis runs the two in order, so a claim that lands late is gone again at once.
   */
  undo?: Array<string | number>;
}

/**
 * Run a raw Redis command (e.g. `['GET', key]`, `['SETEX', key, ttl, value]`).
 * Returns the result, or `null` if Redis is unavailable or the command fails —
 * callers treat `null` as a cache miss rather than an error.
 */
export async function redisCommand<T>(command: Array<string | number>, options?: RedisCommandOptions): Promise<T | null> {
  return (await redisCommandWithAvailability<T>(command, options)).value;
}

/**
 * Run a command while preserving the distinction between an unavailable Redis
 * connection and a successful command whose Redis reply is legitimately null
 * (for example, `SET ... NX` when another worker owns the claim).
 *
 * `available: false` after a timeout or a broken connection does not say that the
 * command did nothing: it can have reached Redis, or still reach it.
 */
export async function redisCommandWithAvailability<T>(
  command: Array<string | number>,
  { timeoutMs = REDIS_TIMEOUT_MS, mustArrive = false, undo }: RedisCommandOptions = {},
): Promise<{ available: boolean; value: T | null }> {
  const c = getClient();
  if (!c) return { available: false, value: null };
  if (!c.isReady) {
    const ready = await waitUntilReady(c);
    if (ready !== 'ready') {
      // A pause during first connect must not arm the 5-second replacement.
      if (ready === 'failed') markFailing(c);
      if (mustArrive) sendLater(c, command);
      return { available: false, value: null };
    }
  }
  if (unanswered && !mustArrive) return { available: false, value: null };
  try {
    const sentAt = Date.now();
    const answer = c.sendCommand(command.map(String)) as Promise<T>;
    if (unanswered) {
      answer.catch(() => sendLater(client ?? c, command));
      return { available: false, value: null };
    }
    const outcome = await waitWithPauseGrace(answer, timeoutMs);
    if (outcome.status === 'rejected') throw outcome.error;
    if (outcome.status === 'answered' || outcome.status === 'answered-after-pause') {
      // After a pause the answer can be read before the timer runs, so the clock decides for a claim.
      const lateClaim = undo && (outcome.status === 'answered-after-pause' || Date.now() - sentAt >= timeoutMs + PAUSE_LATENESS_MS);
      if (!lateClaim) return { available: true, value: outcome.value ?? null };
    }
    if (mustArrive && outcome.status !== 'answered') answer.catch(() => sendLater(client ?? c, command));
    // Nobody waits for it, and for a claim answered late its lease may have run out.
    // A connection that is gone takes both commands with it, or has run the claim already.
    if (undo) sendLater(c, undo);
    if (outcome.status !== 'timed-out') {
      // Nothing was learned about Redis (or the claim was returned as late); do not mark it silent or arm replacement.
      return { available: false, value: null };
    }
    if (client === c && !unanswered) {
      unanswered = true;
      markFailing(c);
      reportOutage({ code: 'NO_ANSWER' });
      answer.then(() => probe(c), () => undefined);
    }
    return { available: false, value: null };
  } catch (error) {
    // The connection went away with the command on it, and Redis may have run it.
    if (undo) sendLater(c, undo);
    else if (mustArrive) sendLater(c, command);
    console.warn('[redis] command failed:', command[0], codeOf(error));
    return { available: false, value: null };
  }
}
