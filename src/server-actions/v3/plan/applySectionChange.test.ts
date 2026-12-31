import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import * as fieldLock from '@/lib/v3/fieldLock';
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
import { applySectionChange } from './index';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { v3RecordChanges } from '@/server-actions/v3/store/changeLog';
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

/** Each row's place in Rock. */
const orders = () => fakeRock.channelItems(MNL_CHANNEL).map((item) => [item.Id, item.Order]);

/**
 * Fails the writes for which `fails` is true, counted from 1 across post, patch and delete. With
 * `lands` Rock makes the change and only the answer is lost.
 */
function failWrites(fails: (nth: number) => boolean, lands = false) {
  let count = 0;
  for (const method of ['post', 'patch', 'del'] as const) {
    const original = originalWrites[method] as (url: string, body?: unknown) => Promise<unknown>;
    fakeRock[method] = (async (url: string, body?: unknown) => {
      const failing = fails(++count);
      if (failing && !lands) throw new Error('Rock API error: 500');
      const answer = await original(url, body);
      if (failing) throw new Error('Rock API error: 500');
      return answer;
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

describe('a heading a convert added that someone changed since (issue 564)', () => {
  const RENAME = ['ACTIVITYTITLE', '<p>Ben was here</p>'] as const;
  const RETIME = ['SECTION', 'length:9'] as const;

  it.each([
    ['renamed', ...RENAME],
    ['given a set time', ...RETIME],
    ['turned into an activity', 'SECTION', ''],
  ])('%s: the inverse is a conflict on that field and writes nothing', async (_name, key, value) => {
    const store = configureStore();
    const made = saved(await send(convert()));
    fakeRock.setValue(made.insertedItemId!, key, value);
    const theirs = sheet();
    const writes = fakeRock.dataWrites().length;

    expect(await send(made.inverse!)).toMatchObject({ status: 'conflict', itemId: made.insertedItemId, field: key, theirs: value });

    expect(sheet()).toEqual(theirs);
    expect(fakeRock.dataWrites()).toHaveLength(writes);
    expect(store.appended).toHaveLength(1);
  });

  it.each([
    ['renamed', ...RENAME],
    ['given a set time', ...RETIME],
  ])('%s after Redo made it again: the second inverse is refused too', async (_name, key, value) => {
    const made = saved(await send(convert()));
    const undone = saved(await send(made.inverse!));
    const again = saved(await send(undone.inverse!));
    expect(again.insertedItemId).not.toBe(made.insertedItemId);
    fakeRock.setValue(again.insertedItemId!, key, value);
    const theirs = sheet();

    expect(await send(again.inverse!)).toMatchObject({ status: 'conflict', itemId: again.insertedItemId, field: key });

    expect(sheet()).toEqual(theirs);
  });

  it('left alone, is taken out by Undo, made again by Redo and taken out by the next Undo', async () => {
    const before = sheet();
    const made = saved(await send(convert()));
    const undone = saved(await send(made.inverse!));
    const again = saved(await send(undone.inverse!));

    saved(await send(again.inverse!));

    expect(sheet()).toEqual(before);
  });

  it('is not taken out by a request that does not say how it should read', async () => {
    const made = saved(await send(convert()));
    const theirs = sheet();

    expect(await send({ ...made.inverse!, remove: { itemId: made.insertedItemId! } as SectionChange['remove'] })).toMatchObject({ status: 'failed', reason: 'invalid' });

    expect(sheet()).toEqual(theirs);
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

    saved(await send({ fields: [], remove: { itemId, title: '<p>Worship</p>', section: 'length:20' } }));
    expect(sheet()).toEqual(before);
    expect(store.appended).toHaveLength(2);
    expect(store.appended[1].p_entries[0].summary).toBe('Removed section "Worship"');
  });

  it('removes only a heading that holds nothing but its title and time', async () => {
    const { insertedItemId } = saved(await send({ fields: [], insert: { beforeItemId: null, title: '<p>Close</p>', section: { kind: 'none' } } }));
    fakeRock.setValue(insertedItemId!, 'DESCRIPTION', '<p>Lights down</p>');

    expect(await send({ fields: [], remove: { itemId: insertedItemId!, title: '<p>Close</p>', section: 'none' } })).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(await send({ fields: [], remove: { itemId: 5, title: '<p>MC1</p>', section: '' } })).toMatchObject({ status: 'failed', reason: 'invalid' });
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
    ['the removed row', { fields: [field(3, 'DURATION', '0', '5')], remove: { itemId: 50, title: '<p>Elsewhere</p>', section: '' } }],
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

  it.each(['end:1441', 'end:2000', 'length:2000'])('refuses %s from a restore too', async (value) => {
    fakeRock.setValue(2, 'SECTION', 'end:75');

    expect(await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'SECTION', baseValue: 'end:75', value, restoring: true })).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.value(2, 'SECTION')).toBe('end:75');
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('restores an unknown section value exactly as Rock held it', async () => {
    expect(await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'SECTION', baseValue: null, value: 'someday', restoring: true })).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'SECTION')).toBe('someday');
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
  it('preserves the exact inverse when a request is replayed', async () => {
    configureStore();
    fakeRock.setValue(2, 'SECTION', '  future:42  ');
    const change = { fields: [field(2, 'SECTION', 'future:42', 'length:20')] };
    const first = saved(await send(change, 'raw-replay'));
    const replay = saved(await send(change, 'raw-replay'));
    expect(replay.inverse).toEqual(first.inverse);
  });

  it('refuses a near match in the same cell history', async () => {
    configureStore();
    fakeRock.setValue(2, 'SECTION', ' future:42 ');
    saved(await send({ fields: [field(2, 'SECTION', 'future:42', 'length:20')] }));
    const writes = fakeRock.dataWrites().length;
    expect(await send({ fields: [field(2, 'SECTION', 'length:20', 'future:42')] })).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toHaveLength(writes);
  });

  it.each(['end:90', 'length:20', 'none', ''])('restores the raw unknown value after changing to %s', async (value) => {
    configureStore();
    fakeRock.setValue(2, 'SECTION', '  future: 42  ');
    const changed = saved(await send({ fields: [field(2, 'SECTION', 'future: 42', value)] }));
    expect(changed.inverse?.fields[0].value).toBe('  future: 42  ');
    saved(await send(changed.inverse!));
    expect(fakeRock.value(2, 'SECTION')).toBe('  future: 42  ');
  });

  it('restores an unknown value through two changes and two undos', async () => {
    configureStore();
    fakeRock.setValue(2, 'SECTION', 'future:42');
    const first = saved(await send({ fields: [field(2, 'SECTION', 'future:42', 'length:20')] }));
    const second = saved(await send({ fields: [field(2, 'SECTION', 'length:20', 'end:90')] }));
    saved(await send(second.inverse!));
    saved(await send(first.inverse!));
    expect(fakeRock.value(2, 'SECTION')).toBe('future:42');
  });

  it.each([3, 50])('refuses an unknown value recorded for another cell %s', async (itemId) => {
    configureStore({ changeLog: [{ id: 1, channel_id: itemId === 50 ? OTHER_CHANNEL : MNL_CHANNEL, revision: 1, entry_index: 0, actor_person_id: 1, actor_display_name: 'Test', changed_at: '2026-08-16T01:00:00Z', item_id: itemId === 50 ? 2 : itemId, field_key: 'SECTION', before_value: 'future:42', after_value: 'none', summary: 'Changed' }] });
    expect(await send({ fields: [field(2, 'SECTION', null, 'future:42')] })).toMatchObject({ status: 'failed', reason: 'rejected', error: expect.stringContaining('version history') });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('refuses unknown values when history is unavailable or has no matching value', async () => {
    for (const configured of [false, true]) {
      if (configured) configureStore(); else unconfigureStore();
      expect(await send({ fields: [field(2, 'SECTION', null, 'future:42')] })).toMatchObject({ status: 'failed', reason: 'rejected', error: expect.stringContaining('version history') });
      expect(fakeRock.dataWrites()).toEqual([]);
    }
  });

  it('refuses an unknown value when the history read fails', async () => {
    configureStore();
    global.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    expect(await send({ fields: [field(2, 'SECTION', null, 'future:42')] })).toMatchObject({ status: 'failed', reason: 'rejected', error: expect.stringContaining('version history') });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('does not read history for a known value when the store is unavailable', async () => {
    unconfigureStore();
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;
    saved(await send({ fields: [field(2, 'SECTION', null, 'length:20')] }));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fakeRock.reads.length).toBe(7);
  });

  it('keeps the known-value Rock and history read counts with a configured store', async () => {
    const store = configureStore();
    const fetchSpy = jest.fn(store.fetchMock);
    global.fetch = fetchSpy as unknown as typeof fetch;
    saved(await send({ fields: [field(2, 'SECTION', null, 'length:20')] }));
    expect(fakeRock.reads.length).toBe(8);
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('change_log'))).toHaveLength(1);
  });

  it.each(['end:1441', 'length:2000', 'end:1e4', 'length:0x1000'])('refuses out of range %s even if history contains it', async (value) => {
    configureStore({ changeLog: [{ id: 1, channel_id: MNL_CHANNEL, revision: 1, entry_index: 0, actor_person_id: 1, actor_display_name: 'Test', changed_at: '2026-08-16T01:00:00Z', item_id: 2, field_key: 'SECTION', before_value: value, after_value: 'none', summary: 'Changed' }] });
    expect(await send({ fields: [field(2, 'SECTION', null, value)] })).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });
  it('undoes a timing change to the exact unknown value Rock held', async () => {
    configureStore();
    fakeRock.setValue(2, 'SECTION', 'future: 42');
    const changed = saved(await send({ fields: [field(2, 'SECTION', 'future: 42', 'length:20')] }));
    saved(await send(changed.inverse!));
    expect(fakeRock.value(2, 'SECTION')).toBe('future: 42');
  });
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

describe('requests that meet', () => {
  it.each([['DURATION', 4], ['SECTION', 2]])('writes nothing while the %s cell of a row is being saved', async (key, itemId) => {
    const release = await acquireFieldLock(MNL_CHANNEL, itemId, key);

    expect(await send(convert())).toMatchObject({ status: 'failed', error: 'This field is being saved. Please try again.' });
    expect(fakeRock.dataWrites()).toEqual([]);
    await release!();
  });

  it('does not remove a section while one of its cells is being saved', async () => {
    const { insertedItemId } = saved(await send({ fields: [], insert: { beforeItemId: null, title: '<p>Close</p>', section: { kind: 'none' } } }));
    const release = await acquireFieldLock(MNL_CHANNEL, insertedItemId!, 'DESCRIPTION');

    expect(await send({ fields: [], remove: { itemId: insertedItemId!, title: '<p>Close</p>', section: 'none' } })).toMatchObject({ status: 'failed' });
    expect(titles()).toContain('Close');
    await release!();
  });

  it('adds one heading when a request is sent twice at once', async () => {
    const store = configureStore();
    const add: SectionChange = { fields: [], insert: { beforeItemId: 2, title: '<p>Worship</p>', section: { kind: 'none' } } };

    await Promise.all([send(add, 'twice'), send(add, 'twice')]);

    expect(titles().filter((title) => title === 'Worship')).toHaveLength(1);
    expect(store.appended).toHaveLength(1);
  });

  it('refuses a second convert made from the same old values, and adds no second heading', async () => {
    configureStore();
    saved(await send(convert()));
    const writes = fakeRock.dataWrites().length;

    expect(await send(convert())).toMatchObject({ status: 'conflict', itemId: 2, field: 'SECTION', theirs: 'end:75' });
    expect(fakeRock.dataWrites()).toHaveLength(writes);
    expect(titles().filter((title) => title === 'After Fast Songs')).toHaveLength(1);
  });

  it('records the whole change when an earlier send died before its version', async () => {
    const store = configureStore();
    fakeRock.setValue(2, 'SECTION', 'end:75');
    fakeRock.setValue(2, 'DURATION', '0');

    saved(await send(convert(), 'same-key'));

    const entries = store.appended[0].p_entries;
    expect(entries.map((entry: any) => entry.summary)).toContain('Converted "Fast Songs" to a section, ends 9:15 AM');
    expect(entries.filter((entry: any) => (entry.field_key ?? entry.fieldKey) === 'DURATION')).toHaveLength(3);
  });

  it('puts an old set time back by Undo after the rows above have grown past it', async () => {
    configureStore();
    saved(await send(convert()));
    const changed = saved(await send({ fields: [field(2, 'SECTION', 'end:75', 'length:20')] }));
    fakeRock.setValue(1, 'DURATION', '90');

    saved(await send(changed.inverse!));

    expect(fakeRock.value(2, 'SECTION')).toBe('end:75');
    // Choosing it again from here is not an Undo.
    expect(await send({ fields: [field(2, 'SECTION', 'end:75', 'end:80')] })).toMatchObject({ status: 'failed', reason: 'rejected' });
  });
});

describe('adding a section at a place', () => {
  it.each([
    ['at the top', null, 0],
    ['at the end with no anchor', undefined, 5],
    ['at the end when the anchor is gone', 999, 5],
  ])('goes %s', async (_name, afterItemId, index) => {
    await addActivity({ channelId: MNL_CHANNEL, afterItemId, title: '<p>Here</p>', section: { kind: 'none' } });

    expect(titles().indexOf('Here')).toBe(index);
  });
});

describe('other history entries of a section', () => {
  it('words a change the classic editor records, and a delete and Undo', async () => {
    const store = configureStore();
    fakeRock.setValue(2, 'SECTION', 'end:75');

    expect(await v3RecordChanges({ channelId: MNL_CHANNEL, entries: [{ itemId: 2, fieldKey: 'SECTION', afterValue: 'end:75' }] })).toMatchObject({ success: true });
    const deleted = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 });
    if (deleted.status !== 'saved') throw new Error(deleted.error);
    await restoreActivity({ channelId: MNL_CHANNEL, snapshot: deleted.restore });

    expect(store.appended.map((body) => body.p_entries[0].summary)).toEqual([
      'Converted "Fast Songs" to a section, ends 9:15 AM',
      'Deleted section "Fast Songs"',
      'Restored section "Fast Songs"',
    ]);
  });
});

describe('when Rock fails part way', () => {
  async function writesOf(change: () => Promise<SectionChange>) {
    const built = await change();
    const count = failWrites(() => false);
    saved(await send(built));
    return count();
  }

  const flows: Array<[string, () => Promise<SectionChange>]> = [
    ['a convert with its next heading', async () => convert()],
    ['its inverse, which removes the heading', async () => saved(await send(convert())).inverse!],
  ];

  const modes: Array<[string, string, () => Promise<SectionChange>, boolean]> = flows.flatMap(([name, change]) => [
    [name, 'fails', change, false],
    [name, 'lands unanswered', change, true],
  ]);

  it.each(modes)('puts back what was written, whichever write of %s %s', async (_name, _how, change, lands) => {
    const total = await writesOf(change);
    expect(total).toBeGreaterThan(4);

    for (let failing = 1; failing <= total; failing++) {
      Object.assign(fakeRock, originalWrites);
      seed();
      const built = await change();
      const before = sheet();
      const places = orders();
      failWrites((nth) => nth === failing, lands);

      const result = await send(built);

      if (result.status === 'saved') {
        // Only a write whose outcome can be read back may leave the change whole.
        expect(sheet()).not.toEqual(before);
        expect(titles().filter((title) => title === 'After Fast Songs').length).toBeLessThanOrEqual(1);
      } else {
        expect({ failing, result }).toEqual({ failing, result: { status: 'failed', reason: 'rock-error', error: 'Could not save these changes to Rock. Nothing was changed.' } });
        expect({ failing, sheet: sheet(), places: orders() }).toEqual({ failing, sheet: before, places });
      }
    }
  });

  it('says a new heading may remain when it cannot be taken out', async () => {
    let made = false;
    fakeRock.post = (async (url: string, body?: unknown) => {
      const answer = await originalWrites.post(url, body);
      if (url === '/ContentChannelItems') made = true;
      return answer;
    }) as never;
    fakeRock.del = (async () => {
      throw new Error('Rock API error: 500');
    }) as never;
    fakeRock.patch = (async (url: string, body?: unknown) => {
      if (made) throw new Error('Rock API error: 500');
      return originalWrites.patch(url, body);
    }) as never;

    const result = await send(convert());

    expect((result as { error: string }).error).toContain('A new section “After Fast Songs” may remain');
  });

  it('records what stays when the removal cannot be confirmed', async () => {
    const store = configureStore();
    const made = saved(await send(convert()));
    const originalGet = fakeRock.get;
    let deleting = false;
    fakeRock.del = (async () => {
      deleting = true;
      throw new Error('Rock API error: 500');
    }) as never;
    fakeRock.get = async (url, params) => {
      if (deleting) throw new Error('Rock API error: 500');
      return originalGet(url, params);
    };

    const result = await send(made.inverse!);
    fakeRock.get = originalGet;

    expect((result as { error: string }).error).toBe('It could not be confirmed that “After Fast Songs” was removed. The other changes were saved. Reload the runsheet and check.');
    expect(store.appended).toHaveLength(2);
    expect(store.appended[1].p_entries.map((entry: any) => entry.after_value ?? entry.afterValue)).toEqual(['', '18', '0', '0']);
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

describe('applySectionChange by a caller who may not write', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is refused before any lock is asked for or any row changes', async () => {
    const lock = jest.spyOn(fieldLock, 'acquireFieldLock');
    const before = sheet();
    const result = await runAsCaller({ ...editorSession('MNL'), personId: 1, personIds: [1] } as never, () => send(convert()));
    expect(result).toEqual({ status: 'failed', reason: 'unauthorized', error: 'Rock writes are not available on this path.' });
    expect(lock).not.toHaveBeenCalled();
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(sheet()).toEqual(before);
  });
});
