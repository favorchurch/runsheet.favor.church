import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { readRockObjectCache, writeRockObjectCache } from '@/server-actions/internal/rockObjectCache';
import { fakeDataCache } from '../plan/__fixtures__/fakeDataCache';
import type { AllowedChannelAccess } from './planCache';

jest.mock('server-only', () => ({}));
jest.mock('next/cache', () => jest.requireActual<any>('../plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGetPublic: jest.fn() }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
  bustRockObjectCache: jest.fn(async () => undefined),
}));

import { readLiveWindow } from './liveWindowSource';
import { readSharedPlanDetails } from './planCache';

const CHANNEL_ID = 77;
const CHANNEL_NAME = 'MNL Crowne // December 20, 2026 // 10AM';
const access: AllowedChannelAccess = {
  allowed: true,
  channelName: CHANNEL_NAME,
  canEdit: true,
  session: {} as never,
  actor: { personId: 1, displayName: 'Test Person' },
};

const caller = (personId: number): CallerSession => ({ personId, personIds: [personId] } as CallerSession);

const mockRock = jest.mocked(rockGetPublic);
const originalFetch = global.fetch;

function seedRock(title: string, duration: string, personName?: string) {
  mockRock.mockImplementation(async (path: string) => {
    if (path === `/ContentChannels/${CHANNEL_ID}`) {
      return {
        Id: CHANNEL_ID,
        Name: CHANNEL_NAME,
        ForeignKey: '9:00:00 AM',
        ContentChannelTypeId: 13,
      };
    }
    if (path === '/Attributes') {
      return [
        { Id: 1, Key: 'ACTIVITYTITLE', Name: 'Activity', FieldTypeId: 1 },
        { Id: 2, Key: 'DURATION', Name: 'Duration', FieldTypeId: 7 },
        ...(personName ? [{ Id: 3, Key: 'PLATFORM', Name: 'Platform', FieldTypeId: 16 }] : []),
      ];
    }
    if (path === '/ContentChannelItems') {
      return [
        {
          Id: 101,
          Title: title,
          Order: 1,
          AttributeValues: {
            ACTIVITYTITLE: { Value: title },
            DURATION: { Value: duration },
            ...(personName ? { PLATFORM: { Value: '1234' } } : {}),
          },
        },
      ];
    }
    if (path === '/AttributeValues') return [];
    if (path === '/People') {
      return [{ Id: 1234, FirstName: personName ?? 'Pat', LastName: 'Example' }];
    }
    return [];
  });
}

describe('fresh reads on shared plan and live window caches', () => {
  beforeEach(() => {
    fakeDataCache.reset();
    mockRock.mockReset();
    jest.mocked(readRockObjectCache).mockClear().mockResolvedValue({ hit: false });
    jest.mocked(writeRockObjectCache).mockClear().mockResolvedValue(undefined);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('readSharedPlanDetails leaves a cold cache empty on fresh and leaves a warm cache untouched', async () => {
    seedRock('Opening Song', '5');

    const coldFresh = await runAsCaller(caller(1), () => readSharedPlanDetails(CHANNEL_ID, access), { fresh: true });
    expect(coldFresh.details.items[0].title).toBe('Opening Song');
    expect(fakeDataCache.entries.size).toBe(0);

    const initial = await readSharedPlanDetails(CHANNEL_ID, access);
    expect(initial.details.items[0].title).toBe('Opening Song');
    expect(fakeDataCache.entries.size).toBe(1);

    seedRock('Updated Song', '10');

    const fresh = await runAsCaller(caller(2), () => readSharedPlanDetails(CHANNEL_ID, access), { fresh: true });
    const cachedAfter = await runAsCaller(caller(1), () => readSharedPlanDetails(CHANNEL_ID, access), { fresh: false });
    const websiteAfter = await readSharedPlanDetails(CHANNEL_ID, access);

    expect(fresh.details.items[0].title).toBe('Updated Song');
    expect(cachedAfter.details.items[0].title).toBe('Opening Song');
    expect(websiteAfter.details.items[0].title).toBe('Opening Song');
  });

  it('readLiveWindow leaves a cold cache empty on fresh and leaves a warm cache untouched', async () => {
    seedRock('Opening Song', '5');

    const coldFresh = await runAsCaller(caller(1), () => readLiveWindow(CHANNEL_ID, 'MNL', access), { fresh: true });
    expect(coldFresh).toEqual({ start: 540, end: 545 });
    expect(fakeDataCache.entries.size).toBe(0);

    const initial = await readLiveWindow(CHANNEL_ID, 'MNL', access);
    expect(initial).toEqual({ start: 540, end: 545 });
    expect(fakeDataCache.entries.size).toBe(1);

    seedRock('Opening Song', '20');

    const fresh = await runAsCaller(caller(2), () => readLiveWindow(CHANNEL_ID, 'MNL', access), { fresh: true });
    const cachedAfter = await runAsCaller(caller(1), () => readLiveWindow(CHANNEL_ID, 'MNL', access), { fresh: false });

    expect(fresh).toEqual({ start: 540, end: 560 });
    expect(cachedAfter).toEqual({ start: 540, end: 545 });
  });

  it('keeps concurrent callers isolated when reading fresh and cached plans', async () => {
    seedRock('Cached Title', '5');
    await readSharedPlanDetails(CHANNEL_ID, access);

    seedRock('Live Title', '12');

    const [fresh, cached] = await Promise.all([
      runAsCaller(caller(1), async () => {
        await new Promise((resolve) => setImmediate(resolve));
        return readSharedPlanDetails(CHANNEL_ID, access);
      }, { fresh: true }),
      runAsCaller(caller(2), async () => {
        await new Promise((resolve) => setImmediate(resolve));
        return readSharedPlanDetails(CHANNEL_ID, access);
      }, { fresh: false }),
    ]);

    expect(fresh.details.items[0].title).toBe('Live Title');
    expect(cached.details.items[0].title).toBe('Cached Title');
  });

  it('uses base cache settings for person-name lookups with fresh off and skips caches with fresh on', async () => {
    const { rockGetPublic: realRockGetPublic } = jest.requireActual<typeof import('@/server-actions/internal/rockFetch')>(
      '@/server-actions/internal/rockFetch',
    );
    const fetchMock = jest.fn<typeof global.fetch>(async (input) => {
      const url = String(input);
      if (url.includes('/AttributeValues')) return new Response('[]', { status: 200 });
      if (url.includes('/People')) {
        return new Response(JSON.stringify([{ Id: 1234, FirstName: 'Sam', LastName: 'Example' }]), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    });
    global.fetch = fetchMock;

    seedRock('Welcome', '5', 'Sam');
    const baseImpl = mockRock.getMockImplementation()!;
    mockRock.mockImplementation(async (path, params, noCache) => {
      if (path === '/AttributeValues' || path === '/People') {
        return realRockGetPublic(path, params, noCache);
      }
      return baseImpl(path, params, noCache);
    });

    const cachedResult = await runAsCaller(caller(1), () => readSharedPlanDetails(CHANNEL_ID, access), { fresh: false });
    expect(cachedResult.details.items[0].attributeValues.PLATFORM).toBe('Sam Example');
    const cachedPersonCalls = mockRock.mock.calls.filter(([path]) => path === '/AttributeValues' || path === '/People');
    expect(cachedPersonCalls).toHaveLength(2);
    expect(cachedPersonCalls.every((call) => call.length === 2 || call[2] === undefined)).toBe(true);
    expect(jest.mocked(readRockObjectCache).mock.calls.map(([path]) => path)).toEqual(['/AttributeValues', '/People']);
    expect(jest.mocked(writeRockObjectCache).mock.calls.map(([path]) => path)).toEqual(['/AttributeValues', '/People']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(init?.cache).toBeUndefined();
      const tag = String(url).includes('/AttributeValues') ? 'rock:attributevalues' : 'rock:people';
      expect(init?.next).toMatchObject({ tags: [tag, 'rock:all'] });
    }

    mockRock.mockClear();
    jest.mocked(readRockObjectCache).mockClear();
    jest.mocked(writeRockObjectCache).mockClear();
    fetchMock.mockClear();

    const freshResult = await runAsCaller(caller(2), () => readSharedPlanDetails(CHANNEL_ID, access), { fresh: true });
    expect(freshResult.details.items[0].attributeValues.PLATFORM).toBe('Sam Example');
    const freshPersonCalls = mockRock.mock.calls.filter(([path]) => path === '/AttributeValues' || path === '/People');
    expect(freshPersonCalls).toHaveLength(2);
    expect(freshPersonCalls.every((call) => call.length === 2 || call[2] === undefined)).toBe(true);
    expect(readRockObjectCache).not.toHaveBeenCalled();
    expect(writeRockObjectCache).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.cache).toBe('no-store');
      expect(init?.next).toBeUndefined();
    }
  });
});
