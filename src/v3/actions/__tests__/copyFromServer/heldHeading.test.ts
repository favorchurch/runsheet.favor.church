import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { ATTRIBUTES, editorSession, fakeRock, unconfigureStore } from '@/server-actions/v3/plan/__fixtures__/fakeRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const SECTION = { Id: 7700, Key: 'SECTION', Name: 'Section', FieldTypeId: 1 };
const SOURCE = 42;
const HERE = 44;
const originalEnv = { ...process.env };

beforeEach(() => {
  fakeDataCache.reset();
  ATTRIBUTES.push(SECTION);
  unconfigureStore();
  fakeRock.reset();
  fakeRock.addChannel(SOURCE, 'MNL Service // August 9, 2026 // 9AM');
  fakeRock.addChannel(HERE, 'MNL Service // August 16, 2026 // 11AM');
  fakeRock.addItem(SOURCE, 1, 1, { ACTIVITYTITLE: 'Pre-service', DURATION: '60' }, 'Pre-service');
  fakeRock.addItem(SOURCE, 2, 2, { ACTIVITYTITLE: 'Word', DURATION: '0', SECTION: 'end:75' }, 'Word');
  fakeRock.addItem(HERE, 101, 1, { ACTIVITYTITLE: 'Pre-service', DURATION: '90' }, 'Pre-service');
  fakeRock.nextId = 2000;
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  ATTRIBUTES.splice(ATTRIBUTES.indexOf(SECTION), 1);
  process.env = { ...originalEnv };
});

describe('a heading held back by the lengths here', () => {
  it.each([
    ['is added once the ticked length makes room for it', ['1:DURATION'], { added: 1, updated: 1, failures: [] }, ['Pre-service', 'Word']],
    ['stays out with nothing ticked', [], { added: 0, updated: 0, failures: [] }, ['Pre-service']],
  ])('%s', async (_what, replaceFields, result, titles) => {
    const actions = jest.requireActual<any>('../../server/copyRows');
    const { landCopyFrom } = jest.requireActual<any>('../../copyFrom');
    const input = { sourceId: SOURCE, targetId: HERE, itemIds: [1, 2], includePeople: false };

    const { preview } = await actions.previewCopyFrom(input);

    expect(preview.rows[1]).toMatchObject({ kind: 'conflict', notes: ['“Word” would end at or before it starts.'] });
    expect(landCopyFrom(preview.here, preview.rows, new Set(replaceFields)).places.has(2)).toBe(titles.length === 2);
    expect(await actions.applyCopyFrom({ ...input, fingerprint: preview.fingerprint, replaceFields })).toEqual(result);
    expect(fakeRock.channelItems(HERE).map((item) => item.Title)).toEqual(titles);
  });
});
