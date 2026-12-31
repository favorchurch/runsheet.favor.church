import 'server-only';

import { setTimeout as sleep } from 'node:timers/promises';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_ID_CLAIM } from '@/auth0-hooks/server/claims';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { getServerSession } from '@/auth0-hooks/server/getServerSession';
import { REDIS_KEY_PREFIX, REDIS_TIMEOUT_MS } from '@/constants/server';
import { ROCK_CAMPUS_CODES } from '@/lib/rosterAccess';
import { sessionOrSignedOut } from '@/lib/signedOut';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';
import { rockResolveAccess, type ResolveResult } from '@/server-actions/internal/rockResolveAccess';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import type { AppPorts, Grant, RedisPort, RedisReply } from './kernel/app-mcp';

const REDIS_DOWN = 'Redis is not available';

/** Set once Redis has answered, and cleared by any failure, so that only then is a command held back for a connection. */
let redisAnswers = false;

/** The app's client connects on first use and answers nothing until it has. */
async function redisConnected(): Promise<void> {
  if (!isRedisEnabled()) throw new Error(REDIS_DOWN);
  const until = Date.now() + REDIS_TIMEOUT_MS;
  while (!redisAnswers) {
    redisAnswers = (await redisCommand(['PING'])) !== null;
    if (!redisAnswers) {
      if (Date.now() >= until) throw new Error(REDIS_DOWN);
      await sleep(20);
    }
  }
}

/**
 * Runs a script through the app's client, and throws when it did not run. The client answers `null` both for a failure
 * and for an empty reply, so the script's reply is put in a list, which is never `null` when Redis ran it.
 */
async function script(source: string, keys: string[], args: string[]): Promise<RedisReply> {
  await redisConnected();
  const reply = await redisCommand<RedisReply[]>(['EVAL', `return {(function()\n${source}\nend)()}`, keys.length, ...keys, ...args]);
  if (!Array.isArray(reply)) {
    redisAnswers = false;
    throw new Error(REDIS_DOWN);
  }
  return reply[0] ?? null;
}

const redis: RedisPort = {
  get: async (key) => (await script("return redis.call('GET', KEYS[1])", [key], [])) as string | null,
  async set(key, value, { ttlSeconds, onlyIfAbsent }) {
    const condition = onlyIfAbsent ? ", 'NX'" : '';
    const seconds = String(Math.max(1, Math.ceil(ttlSeconds)));
    return (await script(`return redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]${condition})`, [key], [value, seconds])) === 'OK';
  },
  del: async (key) => (await script("return redis.call('DEL', KEYS[1])", [key], [])) as number,
  eval: script,
};

/**
 * The signed-in person, as the website knows them. `personIds` are the ids the website works access out with: the
 * sign-in's other ids count only while the person is the one the sign-in itself names.
 */
async function browserPerson(): ReturnType<AppPorts<CallerSession>['browserPerson']> {
  const session = await sessionOrSignedOut(getRockSession);
  if (!session) return null;
  const { contact } = session;
  const user = (await getServerSession())?.user;
  if (!(contact.id > 0) || !user?.sub) return null;
  const named = user[ROCK_PERSON_FOUND_CLAIM] !== false && Number(user[ROCK_PERSON_ID_CLAIM]) === contact.id;
  return {
    personId: contact.id,
    personIds: named ? [contact.id, ...session.personIds.filter((id) => id !== contact.id)] : [contact.id],
    sub: String(user.sub),
    name: contact.fullName || contact.firstName || '',
    email: contact.email || undefined,
    campus: contact.campusId == null ? undefined : ROCK_CAMPUS_CODES[contact.campusId],
  };
}

/** A person by id and nothing more, so that Rock can be asked what they may see with no browser session behind it. */
const namedOnly = (personId: number, personIds: number[]): CallerSession => ({
  contact: { id: personId, firstName: '', lastName: '', nickName: '', fullName: '', email: '', campusId: null },
  rolesMap: {},
  access: {
    campusIds: [],
    runsheetCampuses: [],
    runsheetEditCampuses: [],
    connectLeaderGroupIds: [],
    regionalLeaderSections: [],
    clusterHeadSections: [],
    departmentHeadSections: [],
  },
  personId,
  personIds,
});

/** What the person behind a pass may see now, by the website's own rule. */
async function resolve(grant: Grant, fresh: boolean): ReturnType<AppPorts<CallerSession>['resolve']> {
  const { personId } = grant;
  const personIds = [personId, ...grant.personIds.filter((id) => id !== personId)];
  let resolved: ResolveResult;
  try {
    // Always from Rock itself: a cached entry is served once more after its window, however old it is.
    resolved = await runAsCaller(namedOnly(personId, personIds), () => rockResolveAccess(personIds, undefined, { noCache: true }), {
      fresh,
    });
  } catch {
    return { ok: false, why: 'outage' };
  }
  // The resolver answers an unknown or inactive person with an empty profile rather than an error.
  if (resolved.contact.id !== personId) return { ok: false, why: 'no-access' };
  const session: CallerSession = {
    ...resolved,
    personId,
    personIds,
    sub: grant.sub,
    ...(grant.checked ? { assistant: grant.clientName } : {}),
  };
  if (assertRunsheetViewAccess(session).allowed) return { ok: true, session };
  // What could not be read may be what would have let them in, so that is no answer about this person.
  return { ok: false, why: resolved.rosterLookupFailed || resolved.partial ? 'outage' : 'no-access' };
}

const run: AppPorts<CallerSession>['run'] = async (session, work, opts) => {
  // Opens together with the first tool that changes something.
  if (opts?.writes || opts?.change) throw new Error('Changes are not available on this path.');
  return runAsCaller(session, work, { fresh: opts?.fresh });
};

// Opens together with the first tool that changes something.
const lock: AppPorts<CallerSession>['lock'] = async () => {
  throw new Error('Locks are not available on this path.');
};

// Opens together with the first tool that changes something.
const reread: AppPorts<CallerSession>['reread'] = async () => {
  throw new Error('Re-reads are not available on this path.');
};

const environment = (): AppPorts<CallerSession>['environment'] => {
  const deployed = process.env.VERCEL_ENV;
  return deployed === 'production' || deployed === 'preview' ? deployed : 'development';
};

/** What Runsheet gives the shared connector code. */
export const runsheetPorts = (): AppPorts<CallerSession> => ({
  app: 'runsheet',
  origin: new URL(process.env.AUTH0_BASE_URL ?? '').origin,
  environment: environment(),
  redis,
  redisPrefix: `${REDIS_KEY_PREFIX}mcp:`,
  browserPerson,
  resolve,
  run,
  lock,
  reread,
});
