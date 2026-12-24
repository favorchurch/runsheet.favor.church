import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorSession, MNL_CHANNEL, seedRunsheets } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { appendChannelChanges } from '@/server-actions/v3/internal/storeRepository';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { configureMemoryStore } from '../../../../tests/integration/apply-to-day-history/memoryStore';
import { v3GetChannelAwareness } from './awareness';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  seedRunsheets();
  configureMemoryStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

async function record(fieldKey: string) {
  await appendChannelChanges(getV3StoreConfig()!, {
    channelId: MNL_CHANNEL,
    actor: { personId: 9, displayName: 'Paolo' },
    entries: [{ itemId: fieldKey === 'apply-point' ? null : 1, fieldKey, summary: 'x' }],
  });
}

/** An apply-point and, in its revision, which activity each restored copy it meant to delete came from. */
async function recordPointWithCopies(copies: number) {
  const origins = Array.from({ length: copies }, (_, i) => ({ itemId: 300 + i, fieldKey: 'apply-delete', beforeValue: String(100 + i), summary: 'x' }));
  await appendChannelChanges(getV3StoreConfig()!, {
    channelId: MNL_CHANNEL,
    actor: { personId: 9, displayName: 'Paolo' },
    entries: [{ itemId: null, fieldKey: 'apply-point', summary: 'x' }, ...origins],
  });
}

const unseen = async () => (await v3GetChannelAwareness(MNL_CHANNEL)).awareness?.hasUnseenChanges;

/** The person last opened the runsheet at this revision. */
function seenAt(revision: number) {
  const marker = { channel_id: MNL_CHANNEL, person_id: 505, display_name: 'Ada Editor', last_seen_revision: revision, seen_at: new Date().toISOString() };
  const readStore = global.fetch;
  global.fetch = (async (url: string, init?: RequestInit) =>
    String(url).includes('seen_markers')
      ? ({ ok: true, status: 200, text: async () => JSON.stringify([marker]) } as Response)
      : readStore(url, init)) as typeof fetch;
}

describe('the changed-since-you-last-opened flag', () => {
  it('is not set by an apply-point alone', async () => {
    await record('apply-point');
    expect(await unseen()).toBe(false);
  });

  it.each([1, 200])('is not set by an apply-point that records where %i restored copies came from', async (copies) => {
    await recordPointWithCopies(copies);
    expect(await unseen()).toBe(false);
  });

  it('is set by an unseen change behind such a record', async () => {
    await record('AUDIO');
    await recordPointWithCopies(20);
    expect(await unseen()).toBe(true);
  });

  it('is set by an unseen change saved before a later apply-point', async () => {
    await record('AUDIO');
    await record('apply-point');
    expect(await unseen()).toBe(true);
  });

  it('is not set by an apply-point saved after the last visit, whatever was seen before it', async () => {
    await record('AUDIO');
    seenAt(1);
    await record('apply-point');
    expect(await unseen()).toBe(false);
  });

  it('is set by an unseen change behind more apply-points than are first looked through', async () => {
    await record('AUDIO');
    for (let i = 0; i < 10; i += 1) await record('apply-point');
    expect(await unseen()).toBe(true);
  });

  it('is set when the changes cannot be read', async () => {
    await record('apply-point');
    const readStore = global.fetch;
    global.fetch = (async (url: string, init?: RequestInit) =>
      String(url).includes('change_log') ? ({ ok: false, status: 503, text: async () => '' } as Response) : readStore(url, init)) as typeof fetch;
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await unseen()).toBe(true);
  });

  it('is set by the changes an apply writes after it', async () => {
    await record('apply-point');
    await record('AUDIO');
    expect(await unseen()).toBe(true);
  });
});
