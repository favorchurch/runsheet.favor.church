import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import {
  ATTRIBUTES,
  configureStore,
  editorSession,
  fakeRock,
  MNL_CHANNEL,
  unconfigureStore,
  viewerSession,
} from './__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('./__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

import type { ApplySectionChangeResult, SectionChange } from '@/lib/v3/sections/change/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { v3SaveRunsheetWithHistory } from '@/server-actions/v3/store/saveWithChangeLog';
import { v3GetChangeLog } from '@/server-actions/v3/store/changeLog';
import { groupVersions, planRestore } from '@/v3/history/model';
import { addActivity, deleteActivity, restoreActivity } from './activities';
import { getServicePlan } from './getServicePlan';
import { applySectionChange } from './applySectionChange';
import { saveField } from './saveField';

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const originalWrites = { post: fakeRock.post, patch: fakeRock.patch, del: fakeRock.del };
const SECTION_ATTRIBUTE = { Id: 7700, Key: 'SECTION', Name: 'Section', FieldTypeId: 1 };
const OTHER_CHANNEL = 77;

/** A sheet that starts at 8:00 AM: Fast Songs starts 60 minutes in, at 9:00 AM. */
function seed() {
  fakeRock.reset();
  fakeRock.addChannel(MNL_CHANNEL, 'MNL Service // August 16, 2026 // 9AM');
  (fakeRock.channels.get(MNL_CHANNEL) as any).ForeignKey = '8:00:00 AM';
  fakeRock.addChannel(OTHER_CHANNEL, 'BNE Service // August 16, 2026 // 9AM');
  const row = (id: number, order: number, title: string, duration: string, more: Record<string, string> = {}) =>
    fakeRock.addItem(MNL_CHANNEL, id, order, { ACTIVITYTITLE: `<p>${title}</p>`, DURATION: duration, ...more }, title);
  row(1, 1, 'Pre-service', '60');
  row(2, 2, 'Fast Songs', '18', { PLATFORM: 'Jo Leader', DESCRIPTION: '<p>High energy</p>', AUDIO: '<p>Mics on</p>', SONGITEMID: '555', SIBLINGKEY: 'sib-fast' });
  row(3, 3, 'Angels Medley', '0', { SONGITEMID: '556' });
  row(4, 4, 'The Joy', '0');
  row(5, 5, 'MC1', '5');
  fakeRock.addItem(OTHER_CHANNEL, 50, 1, { ACTIVITYTITLE: '<p>Elsewhere</p>', DURATION: '5' }, 'Elsewhere');
  fakeRock.nextId = 2000;
}

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  ATTRIBUTES.push(SECTION_ATTRIBUTE);
  seed();
  unconfigureStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  if (ATTRIBUTES.includes(SECTION_ATTRIBUTE)) ATTRIBUTES.splice(ATTRIBUTES.indexOf(SECTION_ATTRIBUTE), 1);
  Object.assign(fakeRock, originalWrites);
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

/** Every row, in order, with every value it stores. An empty value and a missing one read alike. */
function sheet() {
  return fakeRock.channelItems(MNL_CHANNEL).map((item) => ({
    id: item.Id,
    title: item.Title,
    values: Object.fromEntries(ATTRIBUTES.map(({ Key }) => [Key, fakeRock.value(item.Id, Key) ?? '']).filter(([, value]) => value !== '')),
  }));
}

const titles = () => fakeRock.channelItems(MNL_CHANNEL).map((item) => item.Title);

let requests = 0;
const send = (change: SectionChange, requestKey = `req-${++requests}`, channelId = MNL_CHANNEL) =>
  applySectionChange({ channelId, requestKey, ...change });

function saved(result: ApplySectionChangeResult) {
  if (result.status !== 'saved') throw new Error(JSON.stringify(result));
  return result;
}

const field = (itemId: number, name: string, baseValue: string | null, value: string) => ({ itemId, field: name, baseValue, value });

/** Fast Songs becomes a section ending 9:15 AM, its songs take the time, and a heading starts before MC1. */
const convert = (): SectionChange => ({
  fields: [
    field(2, 'SECTION', null, 'end:75'),
    field(2, 'DURATION', '18', '0'),
    field(3, 'DURATION', '0', '5'),
    field(4, 'DURATION', '0', '10'),
  ],
  insert: { beforeItemId: 5, title: '<p>After Fast Songs</p>', section: { kind: 'none' } },
});

/** Fails the writes for which `fails` is true, counted from 1 across post, patch and delete. */
function failWrites(fails: (nth: number) => boolean) {
  let count = 0;
  for (const method of ['post', 'patch', 'del'] as const) {
    const original = originalWrites[method] as (url: string, body?: unknown) => Promise<unknown>;
    fakeRock[method] = (async (url: string, body?: unknown) => {
      if (fails(++count)) throw new Error('Rock API error: 500');
      return original(url, body);
    }) as never;
  }
  return () => count;
}

describe('a convert', () => {
  it('writes the heading, the songs and the next heading as one version, and keeps people, notes and song', async () => {
    const store = configureStore();
    const before = sheet();

    const result = saved(await send(convert()));

    const after = sheet();
    expect(titles()).toEqual(['Pre-service', 'Fast Songs', 'Angels Medley', 'The Joy', 'After Fast Songs', 'MC1']);
    const expected = before.map((row) => ({ ...row, values: { ...row.values } }));
    expected[1].values = { ...expected[1].values, DURATION: '0', SECTION: 'end:75' };
    expected[2].values.DURATION = '5';
    expected[3].values.DURATION = '10';
    expect(after.filter((row) => row.id !== result.insertedItemId)).toEqual(expected);
    expect(after.find((row) => row.id === result.insertedItemId)?.values).toEqual({ ACTIVITYTITLE: '<p>After Fast Songs</p>', DURATION: '0', SECTION: 'none' });

    expect(store.appended).toHaveLength(1);
    expect(store.appended[0].p_entries.map((e: any) => [e.field_key ?? e.fieldKey, e.summary])).toEqual([
      ['SECTION', 'Converted "Fast Songs" to a section, ends 9:15 AM'],
      ['DURATION', expect.any(String)],
      ['DURATION', expect.any(String)],
      ['DURATION', expect.any(String)],
      ['activity', 'Added section "After Fast Songs"'],
    ]);
  });

  it('is taken back by its inverse as one more version, the heading it added removed', async () => {
    const store = configureStore();
    const before = sheet();
    const made = saved(await send(convert()));

    saved(await send(made.inverse!));

    expect(sheet()).toEqual(before);
    expect(store.appended).toHaveLength(2);
  });

  it('adds no second heading and no second version when the same request is sent again', async () => {
    const store = configureStore();
    const first = saved(await send(convert(), 'same-key'));
    const writes = fakeRock.dataWrites().length;

    const again = saved(await send(convert(), 'same-key'));

    expect(again.insertedItemId).toBe(first.insertedItemId);
    expect(again.inverse).toEqual(first.inverse);
    expect(fakeRock.dataWrites()).toHaveLength(writes);
    expect(titles().filter((title) => title === 'After Fast Songs')).toHaveLength(1);
    expect(store.appended).toHaveLength(1);
  });

  it('finishes a heading whose done mark failed without recording it twice', async () => {
    const store = configureStore();
    fakeRock.patch = (async (url: string, body?: any) => {
      if (body && 'ForeignKey' in body) throw new Error('Rock API error: 500');
      return originalWrites.patch(url, body);
    }) as never;
    saved(await send(convert(), 'same-key'));
    fakeRock.patch = originalWrites.patch;

    saved(await send(convert(), 'same-key'));

    expect(titles().filter((title) => title === 'After Fast Songs')).toHaveLength(1);
    expect(store.appended).toHaveLength(1);
  });
});

describe('a timing change and a convert back', () => {
  beforeEach(async () => {
    saved(await send(convert()));
  });

  it.each([
    ['a timing change', () => field(2, 'SECTION', 'end:75', 'length:20'), 'Set section time on "Fast Songs" to 20 min'],
    ['Convert to activity', () => field(2, 'SECTION', 'end:75', ''), 'Converted "Fast Songs" to an activity'],
  ])('%s is one version, changes only the set time, and its inverse puts it back', async (_name, change, summary) => {
    const store = configureStore();
    const before = sheet();

    const result = saved(await send({ fields: [change()] }));

    const expected = before.map((row) => ({ ...row, values: { ...row.values } }));
    if (change().value) expected[1].values.SECTION = change().value;
    else delete expected[1].values.SECTION;
    expect(sheet()).toEqual(expected);
    expect(store.appended).toHaveLength(1);
    expect(store.appended[0].p_entries[0].summary).toBe(summary);

    saved(await send(result.inverse!));
    expect(sheet()).toEqual(before);
    expect(store.appended).toHaveLength(2);
  });
});

describe('adding a section', () => {
  it.each([
    [
      'applySectionChange',
      async () => saved(await send({ fields: [], insert: { beforeItemId: 2, title: '<p>Worship</p>', section: { kind: 'length', minutes: 20 } } })).insertedItemId!,
    ],
    [
      'addActivity',
      async () => {
        const result = await addActivity({ channelId: MNL_CHANNEL, afterItemId: 1, title: '<p>Worship</p>', section: { kind: 'length', minutes: 20 } });
        if (result.status !== 'saved') throw new Error(JSON.stringify(result));
        return result.itemId;
      },
    ],
  ])('through %s is one version, and removing it is one more that leaves every row in its order', async (_name, add) => {
    const store = configureStore();
    const before = sheet();

    const itemId = await add();

    expect(titles()).toEqual(['Pre-service', 'Worship', 'Fast Songs', 'Angels Medley', 'The Joy', 'MC1']);
    expect(fakeRock.value(itemId, 'SECTION')).toBe('length:20');
    expect(fakeRock.value(itemId, 'DURATION')).toBe('0');
    expect(store.appended).toHaveLength(1);
    expect(store.appended[0].p_entries).toHaveLength(1);

    saved(await send({ fields: [], remove: { itemId } }));
    expect(sheet()).toEqual(before);
    expect(store.appended).toHaveLength(2);
    expect(store.appended[1].p_entries[0].summary).toBe('Removed section "Worship"');
  });

  it('removes only a heading that holds nothing but its title and time', async () => {
    const { insertedItemId } = saved(await send({ fields: [], insert: { beforeItemId: null, title: '<p>Close</p>', section: { kind: 'none' } } }));
    fakeRock.setValue(insertedItemId!, 'DESCRIPTION', '<p>Lights down</p>');

    expect(await send({ fields: [], remove: { itemId: insertedItemId! } })).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(await send({ fields: [], remove: { itemId: 5 } })).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(titles()).toEqual(['Pre-service', 'Fast Songs', 'Angels Medley', 'The Joy', 'MC1', 'Close']);
  });
});

describe('deleting a section', () => {
  it('removes that row only, and Undo brings back every field and its place', async () => {
    saved(await send(convert()));
    const before = sheet();

    const deleted = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 });
    if (deleted.status !== 'saved') throw new Error(deleted.error);
    expect(sheet()).toEqual(before.filter((row) => row.id !== 2));

    const restored = await restoreActivity({ channelId: MNL_CHANNEL, snapshot: deleted.restore });
    if (restored.status !== 'saved') throw new Error(restored.error);
    expect(sheet()).toEqual(before.map((row) => (row.id === 2 ? { ...row, id: restored.itemId } : row)));
  });
});

describe('who may change a section', () => {
  // The gate answers another campus as not found, so the runsheet is not revealed.
  it.each([
    ['a viewer', () => viewerSession(), 'unauthorized'],
    ['an editor of another campus', () => editorSession('BNE'), 'not-found'],
  ])('%s writes nothing', async (_name, session, reason) => {
    mockSession.mockResolvedValue(session());

    expect(await send(convert())).toMatchObject({ status: 'failed', reason });
    expect(await addActivity({ channelId: MNL_CHANNEL, title: '<p>Worship</p>', section: { kind: 'none' } })).toMatchObject({ status: 'failed', reason });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([
    ['a field', { fields: [field(50, 'DURATION', '5', '9')] }],
    ['the insert anchor', { fields: [field(3, 'DURATION', '0', '5')], insert: { beforeItemId: 50, title: '<p>X</p>', section: { kind: 'none' as const } } }],
    ['the removed row', { fields: [field(3, 'DURATION', '0', '5')], remove: { itemId: 50 } }],
  ])('refuses an item of another runsheet as %s and writes nothing', async (_name, change) => {
    expect(await send(change)).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });
});

describe('what is checked before the first write', () => {
  it('writes nothing when any base value differs, and names the field and what it holds', async () => {
    fakeRock.setValue(4, 'DURATION', '7');

    expect(await send(convert())).toMatchObject({ status: 'conflict', itemId: 4, field: 'DURATION', theirs: '7' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([
    ['an end before the section starts', { fields: [field(2, 'SECTION', null, 'end:30')] }],
    ['an end at its start', { fields: [field(2, 'SECTION', null, 'end:60')] }],
    ['a length of 0', { fields: [field(2, 'SECTION', null, 'length:0')] }],
    ['minutes past a day', { fields: [field(2, 'SECTION', null, 'end:1441')] }],
    ['a new heading that ends at its start', { fields: [], insert: { beforeItemId: 2, title: '<p>X</p>', section: { kind: 'end' as const, minutes: 60 } } }],
    ['a new heading past a day', { fields: [], insert: { beforeItemId: 2, title: '<p>X</p>', section: { kind: 'length' as const, minutes: 1441 } } }],
    ['a new heading with negative minutes', { fields: [], insert: { beforeItemId: 2, title: '<p>X</p>', section: { kind: 'end' as const, minutes: -1 } } }],
  ])('refuses %s', async (_name, change) => {
    expect(await send(change)).toMatchObject({ status: 'failed' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('judges the end on the runsheet as the change leaves it', async () => {
    // The row above grows to 80 minutes in the same change, so 9:15 AM is no longer after the start.
    expect(await send({ fields: [field(1, 'DURATION', '60', '80'), field(2, 'SECTION', null, 'end:75')] })).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('refuses the same end from addActivity and from saveField', async () => {
    expect(await addActivity({ channelId: MNL_CHANNEL, afterItemId: 1, title: '<p>X</p>', section: { kind: 'end', minutes: 60 } })).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'SECTION', baseValue: null, value: 'end:60' })).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('refuses minutes past a day from a restore too', async () => {
    expect(await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'SECTION', baseValue: null, value: 'end:1441', restoring: true })).toMatchObject({ status: 'failed' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('takes a restore of an end that rows above have since passed', async () => {
    expect(await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'SECTION', baseValue: null, value: 'end:30', restoring: true })).toMatchObject({ status: 'saved' });
  });
});

describe('a runsheet whose Rock channel has no SECTION field', () => {
  beforeEach(() => {
    ATTRIBUTES.splice(ATTRIBUTES.indexOf(SECTION_ATTRIBUTE), 1);
  });

  it('refuses a section change and a new section before any write', async () => {
    expect(await send(convert())).toMatchObject({ status: 'failed', error: 'Sections are not set up for this runsheet.' });
    expect(await addActivity({ channelId: MNL_CHANNEL, title: '<p>X</p>', section: { kind: 'none' } })).toMatchObject({ status: 'failed' });
    expect(fakeRock.writes).toEqual([]);
  });

  it('refuses saveField on SECTION as a field that cannot be edited, never as a conflict', async () => {
    expect(await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'SECTION', baseValue: 'none', value: 'end:75' })).toEqual({
      status: 'failed',
      reason: 'invalid',
      error: 'This field cannot be edited.',
    });
    expect(fakeRock.writes).toEqual([]);
  });
});

describe('version history of a section change', () => {
  async function history() {
    const log = await v3GetChangeLog(MNL_CHANNEL);
    const loaded = await getServicePlan(MNL_CHANNEL);
    if (!log.success || !loaded.success) throw new Error('unreadable');
    return { entries: log.entries as V3ChangeLogEntry[], plan: loaded.plan };
  }

  it('reads in plain words, without the key or the stored form', async () => {
    configureStore();
    saved(await send(convert()));
    saved(await send({ fields: [field(2, 'SECTION', 'end:75', 'length:20')] }));
    await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'SECTION', baseValue: 'length:20', value: 'end:80' });

    const { entries, plan } = await history();
    const lines = groupVersions(entries, plan).map((version) => version.summary);

    expect(lines[0]).toBe('Set section time on "Fast Songs" to end 9:20 AM.');
    expect(lines[1]).toBe('Set section time on "Fast Songs" to 20 min.');
    expect(lines[2]).toMatch(/^Converted "Fast Songs" to a section, ends 9:15 AM\. /);
    expect(lines[2]).toContain('Added section "After Fast Songs"');
    // The heading's own 0 minutes are part of the convert, not a change to read about.
    expect(lines[2]).not.toContain('Duration on "Fast Songs"');
    expect(lines.join(' ')).not.toMatch(/SECTION|end:|length:/);
  });

  it('restores a version from before a convert as the ordinary row and its minutes', async () => {
    configureStore();
    await saveField({ channelId: MNL_CHANNEL, itemId: 5, field: 'DURATION', baseValue: '5', value: '6' });
    saved(await send(convert()));
    const { entries, plan } = await history();

    const { writes } = planRestore(entries, 1, plan);
    for (const write of writes) expect(await saveField(write)).toMatchObject({ status: 'saved' });

    expect(fakeRock.value(2, 'SECTION') ?? '').toBe('');
    expect([2, 3, 4].map((id) => fakeRock.value(id, 'DURATION'))).toEqual(['18', '0', '0']);
  });

  it('words a section saved by the classic editor the same way', async () => {
    const store = configureStore();
    const result = await v3SaveRunsheetWithHistory({
      channelId: MNL_CHANNEL,
      items: [{ id: 2, title: 'Fast Songs', order: 2, duration: 18, attributeValues: { SECTION: 'end:75' }, changedKeys: ['SECTION'] }],
      deletedItemIds: [],
    });

    expect(result).toMatchObject({ success: true, historyRecorded: true });
    expect(store.appended[0].p_entries.map((entry: any) => entry.summary)).toEqual(['Converted "Fast Songs" to a section, ends 9:15 AM']);
  });
});

describe('when Rock fails part way', () => {
  async function writesOf(change: () => Promise<SectionChange>) {
    const built = await change();
    const count = failWrites(() => false);
    saved(await send(built));
    return count();
  }

  it.each([
    ['a convert with its next heading', async () => convert()],
    [
      'its inverse, which removes the heading',
      async () => saved(await send(convert())).inverse!,
    ],
  ])('puts back what was written, whichever write of %s fails', async (_name, change) => {
    const total = await writesOf(change);
    expect(total).toBeGreaterThan(4);

    for (let failing = 1; failing <= total; failing++) {
      Object.assign(fakeRock, originalWrites);
      seed();
      const built = await change();
      const before = sheet();
      failWrites((nth) => nth === failing);

      const result = await send(built);

      if (result.status === 'saved') {
        // Only the done mark of a new heading may fail on a change that is otherwise whole.
        expect(sheet()).not.toEqual(before);
        expect(fakeRock.channelItems(MNL_CHANNEL).some((item) => item.ForeignKey?.startsWith('v3pend:'))).toBe(true);
      } else {
        expect({ failing, result }).toEqual({ failing, result: { status: 'failed', reason: 'rock-error', error: 'Could not save these changes to Rock. Nothing was changed.' } });
        expect({ failing, sheet: sheet() }).toEqual({ failing, sheet: before });
      }
    }
  });

  it('says what remains when the putting back fails too', async () => {
    // The first two fields land, then nothing more does.
    failWrites((nth) => nth > 2);

    const result = await send(convert());

    expect(result).toMatchObject({ status: 'failed', reason: 'rock-error' });
    expect((result as { error: string }).error).toMatch(/not everything could be put back\..*still holds the new value/);
    expect((result as { error: string }).error).not.toContain('Nothing was changed');
  });
});
