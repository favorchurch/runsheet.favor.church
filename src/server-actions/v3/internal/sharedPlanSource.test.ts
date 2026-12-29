import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '../plan/__fixtures__/fakeDataCache';
import { editorSession, fakeRock, MNL_CHANNEL, seedRunsheets, unconfigureStore } from '../plan/__fixtures__/fakeRock';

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

describe('the name of a template', () => {
  const template = (values: Record<string, { Value: string }> | Error) => {
    fakeRock.addChannel(900, 'MNL // Runsheet Master Template');
    // Rock sends attribute values only when they are asked for.
    const get = fakeRock.get.bind(fakeRock);
    jest.spyOn(fakeRock, 'get').mockImplementation(async (url: string, params?: any) => {
      const answer = await get(url, params);
      if (url !== '/ContentChannels/900' || params?.loadAttributes !== 'simple') return answer;
      if (values instanceof Error) throw values;
      return { ...(answer as object), AttributeValues: values };
    });
  };

  it('is its own name, not its channel name', async () => {
    template({ RunsheetTemplateName: { Value: 'Sunday Template' } });
    expect((await loadSharedPlanDetails(900)).details).toMatchObject({ name: 'MNL // Runsheet Master Template', templateName: 'Sunday Template' });

    const result = await getServicePlan(900);
    expect(result).toMatchObject({ success: true, plan: { templateName: 'Sunday Template' } });
  });

  it('is what the Templates list shows for one with no name of its own', async () => {
    template({});
    expect((await loadSharedPlanDetails(900)).details.templateName).toBe('Master template');
  });

  it('is left out when it cannot be read, and the template still opens', async () => {
    template(new Error('Rock API error: 500'));
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const { details } = await loadSharedPlanDetails(900);
    expect(details.name).toBe('MNL // Runsheet Master Template');
    expect(details).not.toHaveProperty('templateName');
    expect(logged).toHaveBeenCalledWith('[v3-plan] template name read failed:', 'Rock API error: 500');
  });

  it('is left out for a service, whose channel attributes are never read', async () => {
    const get = jest.spyOn(fakeRock, 'get');
    expect((await loadSharedPlanDetails(MNL_CHANNEL)).details).not.toHaveProperty('templateName');
    const channelReads = get.mock.calls.filter(([url]) => url === `/ContentChannels/${MNL_CHANNEL}`);
    expect(channelReads).toHaveLength(1);
    expect(channelReads[0][1]?.loadAttributes).toBeUndefined();
  });
});
