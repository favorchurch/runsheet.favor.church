import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { configureStore, editorSession, fakeRock, seedRunsheets } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import type { ApplyChange } from '@/lib/v3/apply/types';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/internal/runsheetChannelList', () => ({ fetchAllRunsheetChannels: jest.fn(async () => [...jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').fakeRock.channels.values()]) }));

import { applyToTarget, readApplyTarget } from '@/server-actions/v3/apply';

it('applies duration to a matching song without overwriting the target key in its title', async () => {
  const fetchBefore = global.fetch;
  try {
    fakeDataCache.reset();
    seedRunsheets();
    fakeRock.addChannel(42, 'MNL Service // August 16, 2026 // 9AM');
    fakeRock.addChannel(43, 'MNL Service // August 16, 2026 // 4PM');
    fakeRock.setValue(3, 'ACTIVITYTITLE', "<p>I've Got Joy</p>");
    fakeRock.items.get(3)!.Title = "I've Got Joy";
    fakeRock.addItem(43, 103, 1, { ACTIVITYTITLE: "<p>I've Got Joy (Bb-B)</p>", DURATION: '35', SONGITEMID: '77' }, "I've Got Joy (Bb-B)");
    configureStore();
    jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
    const changes: ApplyChange[] = [{ id: 'length', kind: 'field', itemId: 3, field: 'DURATION', before: '35', after: '40' }];
    const read = await readApplyTarget({ sourceChannelId: 42, targetChannelId: 43, changes });
    expect(read.success).toBe(true);
    if (!read.success) throw new Error(read.error);
    const fit = read.fits[0];
    expect(fit).toMatchObject({ fit: 'ready', targetItemId: 103 });
    if (!('seen' in fit)) throw new Error('missing target');
    const result = await applyToTarget({ sourceChannelId: 42, targetChannelId: 43, changes, selected: [{ id: 'length', targetItemId: 103, seen: fit.seen }] });
    expect(result).toMatchObject({ success: true, outcomes: [{ id: 'length', status: 'saved' }] });
    expect(fakeRock.value(103, 'DURATION')).toBe('40');
    expect(fakeRock.value(103, 'ACTIVITYTITLE')).toBe("<p>I've Got Joy (Bb-B)</p>");
  } finally { global.fetch = fetchBefore; }
});
