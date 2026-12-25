import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { ATTRIBUTES, editorSession, fakeRock, unconfigureStore } from '@/server-actions/v3/plan/__fixtures__/fakeRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

import type { PlanActivity } from '@/lib/v3/plan/types';
import { pairActivities } from '../fieldModel';
import { applyCopyRows, previewCopyRows } from '../server/copyRows';

const originalEnv = { ...process.env };
const originals = { get: fakeRock.get };
const SECTION_ATTRIBUTE = { Id: 7700, Key: 'SECTION', Name: 'Section', FieldTypeId: 1 };
const NINE = 42;
const ELEVEN = 44;
const DAY = 'August 16, 2026';

function add(channelId: number, id: number, order: number, title: string, duration: string, more: Record<string, string> = {}) {
  fakeRock.addItem(channelId, id, order, { ACTIVITYTITLE: `<p>${title}</p>`, DURATION: duration, ...more }, title);
}

/** The 9AM sheet starts at 8:00 AM and has Fast Songs as a section ending 9:15 AM. */
function seed(target: (addRow: (id: number, order: number, title: string, duration: string, more?: Record<string, string>) => void) => void) {
  fakeRock.reset();
  fakeRock.addChannel(NINE, `MNL Service // ${DAY} // 9AM`);
  fakeRock.addChannel(ELEVEN, `MNL Service // ${DAY} // 11AM`);
  (fakeRock.channels.get(NINE) as any).ForeignKey = '8:00:00 AM';
  (fakeRock.channels.get(ELEVEN) as any).ForeignKey = '10:00:00 AM';
  add(NINE, 1, 1, 'Pre-service', '60');
  add(NINE, 2, 2, 'Fast Songs', '0', { SECTION: 'end:75' });
  add(NINE, 3, 3, 'Angels Medley', '5');
  target((...row) => add(ELEVEN, ...row));
  fakeRock.nextId = 2000;
}

beforeEach(() => {
  fakeDataCache.reset();
  ATTRIBUTES.push(SECTION_ATTRIBUTE);
  unconfigureStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  ATTRIBUTES.splice(ATTRIBUTES.indexOf(SECTION_ATTRIBUTE), 1);
  Object.assign(fakeRock, originals);
  process.env = { ...originalEnv };
});

const selection = (itemIds = [2]) => ({ sourceId: NINE, targetId: ELEVEN, itemIds, includePeople: false });

async function preview(itemIds?: number[]) {
  const result = await previewCopyRows(selection(itemIds));
  if (!result.success) throw new Error(result.error);
  return result.preview;
}

async function copy(replaceFields: string[] = [], itemIds?: number[]) {
  const { fingerprint } = await preview(itemIds);
  return applyCopyRows({ ...selection(itemIds), fingerprint, replaceFields });
}

const elevenTitles = () => fakeRock.channelItems(ELEVEN).map((item) => item.Title);

describe('Copy rows with a section', () => {
  it('adds a heading with its stored set time, which counts from the other sheet\'s own start', async () => {
    seed((row) => row(101, 1, 'Pre-service', '60'));

    expect((await preview()).rows[0]).toMatchObject({ kind: 'add' });
    expect(await copy()).toEqual({ added: 1, updated: 0, failures: [] });

    const added = fakeRock.channelItems(ELEVEN)[1];
    expect(added.Title).toBe('Fast Songs');
    expect(fakeRock.value(added.Id, 'SECTION')).toBe('end:75');
  });

  it('sets the matched heading\'s time once the replacement is ticked', async () => {
    seed((row) => {
      row(101, 1, 'Pre-service', '60');
      row(102, 2, 'Fast Songs', '0', { SECTION: 'length:30' });
    });

    expect((await preview()).rows[0].updates).toEqual([expect.objectContaining({ id: '2:SECTION', conflict: true })]);
    expect(await copy()).toMatchObject({ updated: 0 });
    expect(await copy(['2:SECTION'])).toEqual({ added: 0, updated: 1, failures: [] });
    expect(fakeRock.value(102, 'SECTION')).toBe('end:75');
    expect(elevenTitles()).toEqual(['Pre-service', 'Fast Songs']);
  });

  it('reads the set time as the other service will', async () => {
    seed((row) => row(101, 1, 'Pre-service', '60'));

    expect((await preview()).rows[0].addFields).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: 'SECTION', raw: 'end:75', text: 'Ends 11:15 AM' })]),
    );
  });

  it('takes the set time off a heading matched by lineage to an activity here', async () => {
    seed((row) => row(102, 1, 'Fast Songs', '0', { SECTION: 'end:75', SIBLINGKEY: 'k' }));
    add(NINE, 4, 4, 'Fast Songs', '7', { SIBLINGKEY: 'k' });

    const [row] = (await preview([4])).rows;

    expect(row.updates.map((update) => update.id)).toEqual(['4:DURATION', '4:SECTION']);
    expect(await copy(['4:DURATION', '4:SECTION'], [4])).toEqual({ added: 0, updated: 1, failures: [] });
    expect(fakeRock.value(102, 'SECTION') ?? '').toBe('');
    expect(fakeRock.value(102, 'DURATION')).toBe('7');
  });

  it('makes a lineage-matched activity a heading only once that is ticked', async () => {
    seed((row) => row(102, 1, 'Fast Songs', '18', { SIBLINGKEY: 'k' }));
    fakeRock.setValue(2, 'SIBLINGKEY', 'k');

    const [row] = (await preview()).rows;

    expect(row.updates.map((update) => [update.id, update.conflict])).toEqual([['2:DURATION', true], ['2:SECTION', true]]);
    expect(await copy()).toMatchObject({ updated: 0 });
    expect(fakeRock.value(102, 'SECTION')).toBeUndefined();
    expect(await copy(['2:DURATION', '2:SECTION'])).toEqual({ added: 0, updated: 1, failures: [] });
    expect([fakeRock.value(102, 'SECTION'), fakeRock.value(102, 'DURATION')]).toEqual(['end:75', '0']);
  });

  it('updates the heading where an activity has the same title', async () => {
    seed((row) => {
      row(101, 1, 'Fast Songs', '7');
      row(102, 2, 'Fast Songs', '0', { SECTION: 'length:30' });
    });

    expect(await copy(['2:SECTION'])).toEqual({ added: 0, updated: 1, failures: [] });
    expect(fakeRock.value(102, 'SECTION')).toBe('end:75');
  });

  it('adds a heading beside an activity of the same title when this service has both', async () => {
    seed((row) => row(101, 1, 'Fast Songs', '7'));
    add(NINE, 4, 4, 'Fast Songs', '7');

    expect(await copy()).toEqual({ added: 1, updated: 0, failures: [] });
    expect(elevenTitles()).toEqual(['Fast Songs', 'Fast Songs']);
  });

  it('says section time is unavailable for a service without the field that has the activity', async () => {
    seed((row) => row(101, 1, 'Fast Songs', '18'));
    fakeRock.get = async (url, params) => {
      const found = await originals.get(url, params);
      return url === '/Attributes' && String(params?.$filter).includes(`'${ELEVEN}'`) ? found.filter((a: { Key: string }) => a.Key !== 'SECTION') : found;
    };

    expect((await preview()).rows[0].notes).toEqual(["Section time isn't available in this service."]);
  });

  it('pairs compared activities by kind as well as title', () => {
    const activity = (id: number, heading: boolean) =>
      ({ id, title: 'Songs', titleText: 'Songs', ...(heading ? { section: { kind: 'none' } } : {}) }) as PlanActivity;

    const pairs = pairActivities([activity(1, true), activity(2, false)], [activity(3, false), activity(4, true)]);

    expect(pairs.map((pair) => [pair.here?.id, pair.there?.id])).toEqual([[1, 4], [2, 3]]);
  });

  it('pairs a heading and an activity of the same title each with its own', async () => {
    seed((row) => {
      row(101, 1, 'Fast Songs', '7');
      row(102, 2, 'Fast Songs', '0', { SECTION: 'end:75' });
    });
    add(NINE, 4, 4, 'Fast Songs', '7');

    const { rows } = await preview([2, 4]);

    expect(rows.map((row) => [row.sourceId, row.targetId, row.kind])).toEqual([
      [2, 102, 'same'],
      [4, 101, 'same'],
    ]);
  });

  it('writes nothing when the only row of that name there is an activity', async () => {
    seed((row) => row(101, 1, 'Fast Songs', '18'));

    const { rows } = await preview();

    expect(rows[0]).toMatchObject({ kind: 'conflict', updates: [], notes: ['“Fast Songs” is an activity in this service, not a section.'] });
    expect(await copy()).toEqual({ added: 0, updated: 0, failures: [] });
    expect(elevenTitles()).toEqual(['Fast Songs']);
  });

  it('does not add a heading that would end before it starts there', async () => {
    seed((row) => row(101, 1, 'Pre-service', '90'));

    expect((await preview()).rows[0]).toMatchObject({ kind: 'conflict', notes: ['“Fast Songs” would end at or before it starts.'] });
    expect(await copy()).toEqual({ added: 0, updated: 0, failures: [] });
  });

  it('says so, and adds nothing, when the other service has no SECTION field', async () => {
    seed((row) => row(101, 1, 'Pre-service', '60'));
    fakeRock.get = async (url, params) => {
      const found = await originals.get(url, params);
      return url === '/Attributes' && String(params?.$filter).includes(`'${ELEVEN}'`) ? found.filter((a: { Key: string }) => a.Key !== 'SECTION') : found;
    };

    expect((await preview()).rows[0]).toMatchObject({ kind: 'conflict', notes: ["Section time isn't available in this service."] });
    expect(await copy()).toEqual({ added: 0, updated: 0, failures: [] });
    expect(elevenTitles()).toEqual(['Pre-service']);
  });
});
