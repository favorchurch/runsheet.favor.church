import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorSession, fakeRock, MNL_CHANNEL, seedRunsheets } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { appendChannelChanges } from '@/server-actions/v3/internal/storeRepository';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { configureMemoryStore } from './__fixtures__/memoryStore';
import { v3GetChannelAwareness } from './awareness';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  seedRunsheets();
  expect(fakeRock.channels.has(MNL_CHANNEL)).toBe(true);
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

const unseen = async () => (await v3GetChannelAwareness(MNL_CHANNEL)).awareness?.hasUnseenChanges;

describe('the changed-since-you-last-opened flag', () => {
  it('is not set by an apply-point alone', async () => {
    await record('apply-point');
    expect(await unseen()).toBe(false);
  });

  it('is set by the changes an apply writes after it', async () => {
    await record('apply-point');
    await record('AUDIO');
    expect(await unseen()).toBe(true);
  });
});
