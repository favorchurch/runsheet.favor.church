/**
 * What the write run takes from the app itself: who the API key belongs to, that person's access from
 * the app's own resolver, its edit check, its Save and its version store. Loaded only after the
 * environment is set, since these modules read it when they load.
 */
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { ROCK_API_KEY, ROCK_API_URL, REDIS_URL } from '@/constants/server';
import { PRODUCTION_V3_STORE_TABLE_PREFIX } from '@/lib/v3/store/config';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { rockResolveAccess } from '@/server-actions/internal/rockResolveAccess';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { fetchChannelVersionHistory } from '@/server-actions/v3/internal/storeRepository';
import { runSaveDraft } from '@/server-actions/v3/plan/draftOps';
import { gateEdit } from '@/server-actions/v3/plan/operations';
import { SaveDraftInputSchema } from '@/server-actions/v3/plan/schemas';
import type { BackfillApp } from './apply';

/** The name version history, "recent changes" and Home show for what the backfill writes. */
export const BACKFILL_AUTHOR = 'Song key update';

/** The person Rock names for the key, or null when it names none. */
async function keyPersonId(): Promise<number | null> {
  const response = await fetch(`${ROCK_API_URL}/People/GetCurrentPerson`, {
    headers: { 'Authorization-Token': ROCK_API_KEY, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
    redirect: 'error',
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Rock answered ${response.status} to whose key this is.`);
  const id: unknown = ((await response.json()) as { Id?: unknown } | null)?.Id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Someone Rock has named and nothing more, which is what their access is worked out as. */
const namedOnly = (personId: number): CallerSession => ({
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
  personIds: [personId],
});

/** Whether a Redis URL names this machine. One that cannot be read is taken to, and is never printed. */
function isThisMachine(url: string): boolean {
  try {
    // Without a host the Redis client connects to localhost.
    return ['', 'localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname.toLowerCase());
  } catch {
    return true;
  }
}

/** The Redis client connects on its first use, so one refusal is not yet an answer. */
const LOCK_CHECK_MS = 8_000;

/** The Redis client's warnings can name its host. This process prints none of their text. */
function hideRedisDetails(): void {
  for (const level of ['warn', 'error'] as const) {
    const print = console[level].bind(console);
    console[level] = (...args: unknown[]) =>
      String(args[0]).startsWith('[redis]') ? print('[redis] a Redis connection or command failed.') : print(...args);
  }
}

export function createBackfillApp(): BackfillApp {
  hideRedisDetails();
  return {
    author: BACKFILL_AUTHOR,

    async storeProblem(env, channelId) {
      const config = getV3StoreConfig();
      if (!config) {
        return 'The version store is not configured, so no version would be recorded.' +
          (env === 'prod' ? ' Production takes VERCEL_ENV=production with its store settings.' : '');
      }
      if ((config.tablePrefix === PRODUCTION_V3_STORE_TABLE_PREFIX) !== (env === 'prod')) {
        return `The version store prefix ${config.tablePrefix} is not the one of --env ${env}.`;
      }
      try {
        await fetchChannelVersionHistory(config, channelId, { limit: 1 });
      } catch (error) {
        return `The version store cannot be read: ${error instanceof Error ? error.message : String(error)}`;
      }
      return null;
    },

    locksAreShared: (env) => Boolean(REDIS_URL) && (env !== 'prod' || !isThisMachine(REDIS_URL)),

    async locksReached() {
      const deadline = Date.now() + LOCK_CHECK_MS;
      try {
        do {
          const release = await acquireFieldLock(0, 0, 'backfill-check');
          if (release) {
            await release();
            return true;
          }
        } while (Date.now() < deadline);
      } catch {
        // A URL the client cannot take. Its error can hold the address, so it is not shown.
      }
      return false;
    },

    async signIn() {
      const personId = await keyPersonId();
      if (personId === null) return 'Rock names no person for the API key in use.';
      const resolved = await runAsCaller(namedOnly(personId), () => rockResolveAccess([personId], undefined, { noCache: true }), {
        fresh: true,
      });
      // The resolver answers an unknown or inactive person with an empty profile rather than an error.
      if (resolved.contact.id !== personId) return `The API key belongs to person ${personId}, who is not an active person in Rock.`;
      if (resolved.rosterLookupFailed) throw new Error('The roster could not be read, so the access is not known.');
      const session: CallerSession = { ...resolved, personId, personIds: [personId] };
      return {
        person: { id: personId, name: resolved.contact.fullName || `Person #${personId}` },

        // Without `writes`, any write inside is refused before it is sent.
        editRefusal: (channelId) =>
          runAsCaller(
            session,
            async () => {
              const access = await requireV3ChannelEditAccess(channelId);
              return access.allowed ? null : access.error;
            },
            { fresh: true },
          ),

        save: (input, isPast) =>
          runAsCaller(
            session,
            async () => {
              const gate = await gateEdit(input.channelId);
              if (!gate.ok) return gate.failure;
              if (isPast()) return { status: 'failed', reason: 'rejected', error: 'The service is in the past.' };
              const actor = { ...gate.ctx.actor, displayName: BACKFILL_AUTHOR };
              return runSaveDraft({ ...gate.ctx, actor }, SaveDraftInputSchema.parse(input));
            },
            { writes: true, fresh: true },
          ),
      };
    },
  };
}
