import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '../plan/__fixtures__/fakeDataCache';
import { editorSession, MNL_CHANNEL, seedRunsheets, unconfigureStore } from '../plan/__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('../plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/internal/rockPreacherNotesAttribute', () => ({ getPreacherNotesAttributeValue: jest.fn(async () => []) }));
jest.mock('@/server-actions/rockGetRosterAssignments', () => ({ rockGetRosterAssignments: jest.fn(async () => null) }));

import { getServicePlan } from '../plan/getServicePlan';
import { loadSharedPlanDetails, type SharedPlanEntry } from './sharedPlanSource';

beforeEach(() => {
  fakeDataCache.reset();
  seedRunsheets();
  unconfigureStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  jest.restoreAllMocks();
});

const columnKeys = (entry: SharedPlanEntry) => entry.details.columns.map((column) => column.key);

describe('the song field in the shared plan', () => {
  it('is told to copy planning without becoming a column', async () => {
    const entry = await loadSharedPlanDetails(MNL_CHANNEL, true);

    expect(entry.hasSongField).toBe(true);
    expect(columnKeys(entry)).toEqual(['ACTIVITYTITLE', 'PLATFORM', 'DESCRIPTION', 'AUDIO']);
  });

  it('leaves the cached entry and the plan sent to the browser as they were', async () => {
    const result = await getServicePlan(MNL_CHANNEL);
    if (!result.success) throw new Error(result.error);

    const [cached] = [...fakeDataCache.entries.values()].map((entry) => JSON.parse(entry.json) as SharedPlanEntry);
    expect(Object.keys(cached)).toEqual(['loadedAt', 'details']);
    expect(Object.keys(cached.details)).toEqual(['channelId', 'name', 'subtitle', 'startTime', 'contentChannelTypeId', 'columns', 'items']);
    expect(columnKeys(cached)).toEqual(['ACTIVITYTITLE', 'PLATFORM', 'DESCRIPTION', 'AUDIO']);
    expect(result.plan.columns.map((column) => column.key)).toEqual(['PLATFORM', 'DESCRIPTION', 'AUDIO']);
    expect(JSON.stringify([cached, result])).not.toMatch(/hasSongField|rowLineage/);
  });
});
