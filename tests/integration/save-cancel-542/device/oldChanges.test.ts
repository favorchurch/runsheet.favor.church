/**
 * Changes the older version kept on a device (runsheet 542): they join the draft, one Save stores them in Rock
 * once, and nothing of them comes back on the next visit.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { openDraftDevice } from '@/v3/draft/device/store';
import { createDraftController } from '@/v3/draft/useRunsheetDraft';
import { createDraft, recordField } from '@/v3/offline/draft';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { createMemoryArea, OfflineStore, toCachedServicePlan } from '@/v3/offline/store';
import { loadUnsaved, saveUnsaved, unsavedKey } from '@/v3/sync/unsavedStore';
import { COUNTDOWN, JOY, SERVICE, ada, fields, rock, saveDraft, seed, signIn, versions } from '../server/world';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../server/world').rockFetchMock);
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));

beforeEach(() => {
  seed();
  signIn(ada);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

// Loaded when called: with the change's source taken away, a test then fails as a test, not as a file that cannot load.
const legacyChanges = (...args: Parameters<typeof import('@/v3/draft/legacy').legacyChanges>) => jest.requireActual<typeof import('@/v3/draft/legacy')>('@/v3/draft/legacy').legacyChanges(...args);

const MARA = { personId: 4021, campus: 'MNL' };

function memoryStorage() {
  const held = new Map<string, string>();
  return {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  };
}

describe('changes kept on a device before Save and Cancel', () => {
  it('are stored once by one Save, and are not offered again', async () => {
    const { getServicePlan } = jest.requireActual<any>('@/server-actions/v3/plan/getServicePlan');
    const loaded = await getServicePlan(SERVICE);
    expect(loaded.success).toBe(true);
    const plan = toCachedServicePlan(loaded.plan);

    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    const old = createDraft(MARA, SERVICE, plan);
    await store.saveDraft(recordField(old, { itemId: JOY, field: 'ACTIVITYTITLE', value: 'The Joy, again', loaded: fields(JOY).ACTIVITYTITLE }));
    const storage = memoryStorage();
    saveUnsaved(storage, unsavedKey(MARA.personId, SERVICE), [{ itemId: COUNTDOWN, field: 'AUDIO', value: 'Mics on', base: fields(COUNTDOWN).AUDIO }]);

    const device = await openDraftDevice(createFakeIndexedDb());
    const send = jest.fn(saveDraft as (input: any) => Promise<any>);
    const visit = async () => {
      const controller = createDraftController({
        plan,
        identity: MARA,
        view: 'table',
        send,
        device: async () => device,
        legacy: legacyChanges(
          async () => store,
          () => storage,
        ),
      });
      await controller.load();
      return controller;
    };

    const first = await visit();
    expect(send).not.toHaveBeenCalled();
    first.continueFound();
    const result = await first.save();
    await first.written();
    expect(result).toMatchObject({ status: 'saved' });
    expect(rock.value(JOY, 'ACTIVITYTITLE')).toBe('The Joy, again');
    expect(rock.value(COUNTDOWN, 'AUDIO')).toBe('Mics on');
    expect(versions).toHaveLength(1);

    const next = await visit();
    expect(next.getSnapshot().found).toBeNull();
    expect(await store.loadDraft(MARA, SERVICE)).toBeNull();
    expect(loadUnsaved(storage, unsavedKey(MARA.personId, SERVICE))).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
