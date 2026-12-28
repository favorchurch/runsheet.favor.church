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
const TEMPLATE = 6;
/** This runsheet starts at 10:00 AM. */
const TEN = 600;
const originalEnv = { ...process.env };

// Loaded inside each test, so the file still collects where these modules do not exist yet.
const actions = () => jest.requireActual<any>('../../server/copyRows');
const landing = (preview: any, ticked: string[]) =>
  jest.requireActual<any>('../../copyFrom').landCopyFrom(preview.here, preview.rows, new Set(ticked));

function add(channelId: number, id: number, title: string, duration: string, section?: string) {
  fakeRock.addItem(channelId, id, id, { ACTIVITYTITLE: title, DURATION: duration, ...(section ? { SECTION: section } : {}) }, title);
}

const input = (itemIds: number[]) => ({ sourceId: SOURCE, targetId: HERE, itemIds, includePeople: false });

async function preview(itemIds: number[]) {
  return (await actions().previewCopyFrom(input(itemIds))).preview;
}

async function copy(itemIds: number[], replaceFields: string[]) {
  const { fingerprint } = await preview(itemIds);
  return actions().applyCopyFrom({ ...input(itemIds), fingerprint, replaceFields });
}

const titlesHere = () => fakeRock.channelItems(HERE).map((item) => item.Title);

beforeEach(() => {
  fakeDataCache.reset();
  ATTRIBUTES.push(SECTION);
  unconfigureStore();
  fakeRock.reset();
  fakeRock.addChannel(SOURCE, 'MNL Service // August 9, 2026 // 9AM');
  fakeRock.addChannel(HERE, 'MNL Service // August 16, 2026 // 11AM');
  fakeRock.nextId = 2000;
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  ATTRIBUTES.splice(ATTRIBUTES.indexOf(SECTION), 1);
  process.env = { ...originalEnv };
});

describe('a heading held back by the lengths here', () => {
  beforeEach(() => {
    add(SOURCE, 1, 'Pre-service', '60');
    add(SOURCE, 2, 'Word', '0', 'end:75');
    add(HERE, 101, 'Pre-service', '90');
  });

  it.each([
    ['is added once the ticked length makes room for it', ['1:DURATION'], { added: 1, updated: 1, failures: [] }, ['Pre-service', 'Word']],
    ['stays out with nothing ticked', [], { added: 0, updated: 0, failures: [] }, ['Pre-service']],
  ])('%s', async (_what, ticked, result, titles) => {
    const planned = await preview([1, 2]);

    expect(planned.rows[1]).toMatchObject({ kind: 'conflict', notes: ['“Word” would end at or before it starts.'] });
    expect(landing(planned, ticked).places.has(2)).toBe(titles.length === 2);
    expect(await copy([1, 2], ticked)).toMatchObject(result);
    expect(titlesHere()).toEqual(titles);
  });
});

describe('a ticked set time on a matched heading', () => {
  it('keeps the heading as it is, and says so, when the new set end would be too early here', async () => {
    add(SOURCE, 1, 'Word', '0', 'end:45');
    add(SOURCE, 2, 'Sermon', '10');
    add(HERE, 101, 'Pre-service', '60');
    add(HERE, 102, 'Word', '0', 'end:90');
    add(HERE, 103, 'Sermon', '10');

    const landed = landing(await preview([1, 2]), ['1:SECTION']);

    expect(landed.tooEarly).toEqual(new Set([1]));
    expect(landed.places.get(2)).toEqual({ number: 3, startMinutes: TEN + 60 });
    expect((await copy([1, 2], ['1:SECTION'])).failures).toEqual([expect.stringContaining('“Word” would end at or before it starts.')]);
    expect(fakeRock.value(102, 'SECTION')).toBe('end:90');
  });

  it('is saved after the lengths that make room for it, whatever the source order', async () => {
    add(SOURCE, 1, 'Word', '0', 'end:45');
    add(SOURCE, 2, 'Pre-service', '30');
    add(HERE, 101, 'Pre-service', '60');
    add(HERE, 102, 'Word', '0', 'end:90');

    expect(await copy([1, 2], ['1:SECTION', '2:DURATION'])).toMatchObject({ added: 0, updated: 2, failures: [] });
    expect(fakeRock.value(102, 'SECTION')).toBe('end:45');
  });
});

describe('what is not a source', () => {
  it.each([
    ['a master template', TEMPLATE],
    ['the runsheet itself', HERE],
  ])('refuses every step for %s', async (_what, sourceId) => {
    fakeRock.addChannel(TEMPLATE, 'MNL // Runsheet Master Template');
    add(TEMPLATE, 600, 'Template row', '5');
    add(HERE, 101, 'Pre-service', '60');
    const asked = { sourceId, targetId: HERE, itemIds: [sourceId === HERE ? 101 : 600], includePeople: false };

    expect(await actions().loadCopySource({ sourceId, targetId: HERE })).toMatchObject({ success: false });
    expect(await actions().previewCopyFrom(asked)).toMatchObject({ success: false });
    expect(await actions().applyCopyFrom({ ...asked, fingerprint: 'a'.repeat(64), replaceFields: [] }))
      .toMatchObject({ error: expect.stringMatching(/cannot copy|different source/) });
    expect(fakeRock.reads).not.toContain('/ContentChannelItems');
    expect(fakeRock.writes).toEqual([]);
  });
});
