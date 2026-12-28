import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { editorSession, fakeRock, unconfigureStore, viewerSession } from '@/server-actions/v3/plan/__fixtures__/fakeRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({
  fetchGrowSchedules: jest.fn(async () => [{ id: 1, name: 'Grow Freedom', iCalendarContent: '' }]),
}));
jest.mock('@/server-actions/v3/internal/runsheetChannelList', () => ({
  fetchAllRunsheetChannels: jest.fn(async () => [...jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').fakeRock.channels.values()]),
}));

import { applyCopyFrom, listCopySources, loadCopySource, previewCopyFrom } from '../../server/copyRows';

const originalEnv = { ...process.env };

const HERE = 44;
const EARLIER = 1;
const LATER = 2;
const KIDS = 3;
const GROW = 4;
const BRISBANE = 5;
const TEMPLATE = 6;
const GLOBAL = 7;

beforeEach(() => {
  fakeDataCache.reset();
  unconfigureStore();
  fakeRock.reset();
  fakeRock.addChannel(HERE, 'MNL Service // August 16, 2026 // 11AM');
  fakeRock.addChannel(EARLIER, 'MNL Service // January 5, 2020 // 9AM');
  fakeRock.addChannel(LATER, 'MNL Youth // March 1, 2031 // 3PM');
  fakeRock.addChannel(KIDS, 'MNL Kids Service // August 16, 2026 // 9AM');
  fakeRock.addChannel(GROW, 'MNL Grow Freedom // August 16, 2026 // 10AM');
  fakeRock.addChannel(BRISBANE, 'BNE Service // August 16, 2026 // 9AM');
  fakeRock.addChannel(TEMPLATE, 'MNL // Runsheet Master Template');
  fakeRock.addChannel(GLOBAL, 'Global Prayer Night // August 16, 2026 // 8PM');
  for (const channelId of [HERE, EARLIER, KIDS, GROW, BRISBANE, TEMPLATE]) {
    fakeRock.addItem(channelId, channelId * 100, 1, { ACTIVITYTITLE: `Row of ${channelId}`, DURATION: '5', PLATFORM: 'Jo Leader', SONGITEMID: '555' });
  }
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
});

const signIn = (session: unknown) => jest.mocked(getRockSession).mockResolvedValue(session as never);
const withAccess = (more: Record<string, string[]>) => {
  const session = editorSession('MNL');
  return { ...session, access: { ...session.access, ...more } };
};
const listed = async () => {
  const result = await listCopySources(HERE);
  if (!result.success) throw new Error(result.error);
  return result.services.map((service) => service.channelId);
};
const selection = (sourceId = EARLIER, targetId = HERE) => ({ sourceId, targetId, itemIds: [sourceId * 100], includePeople: false });
const application = (sourceId = EARLIER) => ({ ...selection(sourceId), fingerprint: 'a'.repeat(64), replaceFields: [] });

describe('services offered to copy from', () => {
  it('lists the other services of the same campus on any date, and no template or Global runsheet', async () => {
    expect(await listed()).toEqual([EARLIER, LATER]);
  });

  it('lists a Kids runsheet only for the Kids team, and a Grow runsheet only for the Grow team', async () => {
    signIn(withAccess({ kidsTeamCampuses: ['MNL'] }));
    expect(await listed()).toEqual([EARLIER, KIDS, LATER]);

    signIn(withAccess({ growTeamCampuses: ['MNL'] }));
    expect(await listed()).toEqual([EARLIER, GROW, LATER]);
  });

  it('reads the rows of a source without people, notes or times', async () => {
    expect(await loadCopySource({ sourceId: EARLIER, targetId: HERE })).toEqual({
      success: true,
      rows: [{ id: 100, number: 1, title: 'Row of 1', section: false, durationMinutes: 5, songItemId: 555 }],
    });
    expect(fakeRock.writes).toEqual([]);
  });

  it('needs only view access to the source', async () => {
    signIn({
      ...viewerSession(),
      rolesMap: { viewer: ['7001'], growEditor: ['1'] },
    });

    expect(await previewCopyFrom(selection(EARLIER, GROW))).toMatchObject({ success: true });
  });
});

describe('access, checked at every step', () => {
  const REFUSED = 'You cannot copy from this service.';

  it('refuses the list to someone who cannot edit this runsheet', async () => {
    signIn(viewerSession());
    expect(await listCopySources(HERE)).toMatchObject({ success: false });
  });

  it('leaves a source the caller cannot view out of the list', async () => {
    expect(await listed()).not.toContain(KIDS);
  });

  const steps: Array<[string, (sourceId: number) => Promise<unknown>]> = [
    ['reading rows', (sourceId: number) => loadCopySource({ sourceId, targetId: HERE })],
    ['preview', (sourceId: number) => previewCopyFrom(selection(sourceId))],
    ['apply', (sourceId: number) => applyCopyFrom(application(sourceId))],
  ];

  it.each(steps)('refuses %s without view access to the source', async (_step, run) => {
    expect(await run(KIDS)).toMatchObject({ error: REFUSED });
    expect(fakeRock.reads).not.toContain('/ContentChannelItems');
    expect(fakeRock.writes).toEqual([]);
  });

  it.each(steps)('refuses %s without edit access to this runsheet', async (_step, run) => {
    signIn(viewerSession());
    expect(await run(EARLIER)).toMatchObject({ error: REFUSED });
    expect(fakeRock.reads).not.toContain('/ContentChannelItems');
    expect(fakeRock.writes).toEqual([]);
  });

  it.each(steps)('refuses %s from another campus', async (_step, run) => {
    signIn({ ...editorSession('MNL'), access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['MNL', 'BNE'] } });
    expect(await run(BRISBANE)).toMatchObject({ error: REFUSED });
  });

  it.each([
    ['a master template', TEMPLATE],
    ['the runsheet itself', HERE],
  ])('refuses every step with %s as the source', async (_what, sourceId) => {
    expect(await loadCopySource({ sourceId, targetId: HERE })).toMatchObject({ success: false });
    expect(await previewCopyFrom(selection(sourceId))).toMatchObject({ success: false });
    expect(await applyCopyFrom(application(sourceId))).toMatchObject({ error: expect.stringMatching(/cannot copy|different source/) });
    expect(fakeRock.reads).not.toContain('/ContentChannelItems');
    expect(fakeRock.writes).toEqual([]);
  });

  it('refuses a caller who may not write before anything is read or written', async () => {
    const reader = { personId: 42, personIds: [42] } as never;

    const result = await runAsCaller(reader, () => applyCopyFrom(application()));

    expect(result).toEqual({ added: 0, updated: 0, failures: [], error: 'Rock writes are not available on this path.' });
    expect(fakeRock.reads).toEqual([]);
    expect(fakeRock.writes).toEqual([]);
  });
});
