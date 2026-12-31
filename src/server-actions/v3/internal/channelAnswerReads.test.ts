import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorOf } from '@/lib/v3/services/testSessions';
import { fakeDataCache } from '../plan/__fixtures__/fakeDataCache';
import { POLL_ACCESS, requireV3ChannelViewAccess } from './channelAccess';
import { readSharedPlanDetails, type AllowedChannelAccess } from './planCache';
import { SharedPlanNotFoundError } from './sharedPlanSource';

jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('../plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/redisClient', () => ({
  isRedisEnabled: () => true,
  redisCommand: jest.fn(async ([command, key, ttl, value]: [string, string, number, string]) => {
    if (command === 'SETEX') mockStored.set(key, { value, until: Date.now() + ttl * 1000 });
    const entry = mockStored.get(key);
    return command === 'GET' && entry && entry.until > Date.now() ? entry.value : null;
  }),
}));

const mockStored = new Map<string, { value: string; until: number }>();
const RIGHT = { Id: 42, Name: 'MNL Example // December 20, 2026 // 10AM', ContentChannelTypeId: 13 };
const OTHER = { ...RIGHT, Id: 43, Name: 'MNL Other // December 13, 2026 // 4PM' };
const { Id: _id, ...NO_ID } = RIGHT;
const originalFetch = global.fetch;
let now = 1_800_000_000_000;
let reads: string[];

/** Rock at the HTTP boundary: the channel read gives each answer in turn, then the last one again. */
function installRock(...answers: Array<{ body: string; status?: number }>) {
  reads = [];
  let turn = 0;
  global.fetch = jest.fn(async (url: any) => {
    const path = new URL(String(url)).pathname.replace(/^.*\/api/, '');
    reads.push(path);
    if (path !== '/ContentChannels/42') return new Response('[]');
    const { body, status } = answers[Math.min(turn++, answers.length - 1)];
    return new Response(body, { status: status ?? 200 });
  }) as any;
}
const json = (body: unknown) => ({ body: JSON.stringify(body) });
const ROCK_DOWN = { body: 'error', status: 500 };
const channelReads = () => reads.filter((path) => path === '/ContentChannels/42').length;

beforeEach(() => {
  now += 3_600_000;
  mockStored.clear();
  fakeDataCache.reset();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(getRockSession).mockResolvedValue({ ...editorOf('MNL'), personId: 1 } as never);
});
afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('the channel lookup', () => {
  it.each([['the right Id', RIGHT], ['no Id', NO_ID]])('accepts an answer with %s', async (_label, body) => {
    installRock(json(body));
    expect(await requireV3ChannelViewAccess(42)).toMatchObject({ allowed: true, channelName: RIGHT.Name });
    expect(channelReads()).toBe(1);
  });

  it('treats an answer with another Id like a failed request, after one retry', async () => {
    installRock(ROCK_DOWN);
    const failed = await requireV3ChannelViewAccess(42);
    installRock(json(OTHER));
    expect(await requireV3ChannelViewAccess(42)).toEqual(failed);
    expect(failed).toMatchObject({ allowed: false });
    expect(failed).not.toHaveProperty('notFound');
    expect(channelReads()).toBe(2);
  });

  it('uses the right answer when the retry gets it', async () => {
    installRock(json(OTHER), json(RIGHT));
    expect(await requireV3ChannelViewAccess(42)).toMatchObject({ allowed: true, channelName: RIGHT.Name });
  });

  it('reports a 404 as not found', async () => {
    installRock({ body: 'missing', status: 404 });
    expect(await requireV3ChannelViewAccess(42)).toMatchObject({ allowed: false, notFound: true });
    expect(channelReads()).toBe(1);
  });

  it('treats an empty answer like a failed request, never as not found, and tries once more', async () => {
    installRock({ body: '' });
    const failed = await requireV3ChannelViewAccess(42);
    expect(failed).toMatchObject({ allowed: false });
    expect(failed).not.toHaveProperty('notFound');
    expect(channelReads()).toBe(2);
    installRock({ body: '' }, json(RIGHT));
    expect(await requireV3ChannelViewAccess(42)).toMatchObject({ allowed: true, channelName: RIGHT.Name });
  });

  it('reads Rock again once a stored answer with another Id has expired, and use does not extend it', async () => {
    installRock(json(OTHER), json(RIGHT));
    const poll = () => requireV3ChannelViewAccess(42, POLL_ACCESS);
    expect(await poll()).toMatchObject({ allowed: false });
    now += 29_000;
    expect(await poll()).toMatchObject({ allowed: false });
    expect(channelReads()).toBe(1);
    now += 1_001;
    expect(await poll()).toMatchObject({ allowed: true, channelName: RIGHT.Name });
  });
});

describe('the shared plan', () => {
  const load = () => readSharedPlanDetails(42, {} as AllowedChannelAccess);

  it.each([['the right Id', RIGHT], ['no Id', NO_ID]])('accepts an answer with %s', async (_label, body) => {
    installRock(json(body));
    expect((await load()).details).toMatchObject({ channelId: 42, name: RIGHT.Name });
  });

  it('fails on an answer with another Id, keeps nothing of it, and loads the next right one', async () => {
    installRock(json(OTHER), json(RIGHT));
    const error = await load().then(() => null, (reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SharedPlanNotFoundError);
    expect(reads).toEqual(['/ContentChannels/42']);
    expect(fakeDataCache.entries.size).toBe(0);
    expect((await load()).details).toMatchObject({ channelId: 42, name: RIGHT.Name });
  });

  it('reports a 404 as not found, and an empty answer as a failed read', async () => {
    installRock({ body: 'missing', status: 404 });
    await expect(load()).rejects.toBeInstanceOf(SharedPlanNotFoundError);
    installRock({ body: '' });
    const error = await load().then(() => null, (reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SharedPlanNotFoundError);
  });
});
