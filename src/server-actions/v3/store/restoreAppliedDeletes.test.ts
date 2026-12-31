import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import * as fieldLock from '@/lib/v3/fieldLock';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { deleteActivity, restoreActivity } from '@/server-actions/v3/plan/activities';
import { editorSession, fakeRock, viewerSession } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { saveField } from '@/server-actions/v3/plan/saveField';
import {
  applyToFour,
  copiesAtFour,
  DELETE_OFFERING,
  DELETE_SERMON,
  FOUR,
  NINE,
  removeFromSource,
  seedServices,
  titlesAtFour,
} from '../../../../tests/integration/apply-to-day-history/applyWorld';
import { configureMemoryStore } from '../../../../tests/integration/apply-to-day-history/memoryStore';
import { v3GetVersionHistory } from './changeLog';
import { previewAppliedDeletes, restoreAppliedDeletes } from './restoreAppliedDeletes';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('../plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/internal/runsheetChannelList', () => ({
  fetchAllRunsheetChannels: jest.fn(async () => [...jest.requireActual<any>('../plan/__fixtures__/fakeRock').fakeRock.channels.values()]),
}));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const originals = { get: fakeRock.get, post: fakeRock.post, patch: fakeRock.patch, del: fakeRock.del };

let store: ReturnType<typeof configureMemoryStore>;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seedServices();
  store = configureMemoryStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  Object.assign(fakeRock, originals);
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

const apply = (...changes: Parameters<typeof applyToFour>[0]) => applyToFour(changes);

/** 9AM never had the offering, so applying its delete needs nothing else. */
const deleteOffering = () => apply(DELETE_OFFERING);

/** The revision of the newest apply-point at 4PM. */
const point = () => Math.max(...store.log.filter((row) => row.field_key === 'apply-point').map((row) => row.revision));
const newest = () => Math.max(0, ...store.log.filter((row) => row.channel_id === FOUR).map((row) => row.revision));
const preview = (revision = point()) => previewAppliedDeletes({ channelId: FOUR, revision });
const restore = (revision = point()) => restoreAppliedDeletes({ channelId: FOUR, revision });
const only = (title: string) => {
  const copies = copiesAtFour(title);
  expect(copies).toHaveLength(1);
  return copies[0];
};
const restoredOne = { success: true, restored: 1, came: ['Offering'], failed: [] };

/** Rock refuses to delete this one activity, so an apply leaves it. */
function refuseDelete(itemId: number) {
  fakeRock.del = async (url) => {
    if (url === `/ContentChannelItems/${itemId}`) throw new Error('Rock API error: 500');
    return originals.del(url);
  };
}

async function save(itemId: number, field: string, baseValue: string, value: string) {
  expect(await saveField({ channelId: FOUR, itemId, field, baseValue, value })).toMatchObject({ status: 'saved' });
}

describe('who may read what an apply deleted', () => {
  it('refuses a viewer before any snapshot is read, and writes nothing', async () => {
    await deleteOffering();
    mockSession.mockResolvedValue(viewerSession());
    store.reads.length = 0;
    fakeRock.writes = [];
    expect(await preview()).toMatchObject({ success: false });
    expect(await restore()).toMatchObject({ success: false });
    expect(store.reads).toEqual([]);
    expect(fakeRock.writes).toEqual([]);
  });

  it('previews ids only, writing nothing', async () => {
    await deleteOffering();
    fakeRock.writes = [];
    expect(await preview()).toEqual({ success: true, comingBack: [104], back: {} });
    expect(fakeRock.writes).toEqual([]);
  });

  it('refuses a request that names no real revision', async () => {
    expect(await restore(-1)).toEqual({ success: false, error: 'Invalid restore request.' });
  });

  it('sends nothing of an apply-point snapshot with the version history', async () => {
    await deleteOffering();
    const history = await v3GetVersionHistory(FOUR);
    expect(history.snapshots).toHaveLength(1);
    expect(history.snapshots![0].snapshot).toEqual({});
  });
});

describe('restoreAppliedDeletes', () => {
  it('recreates the activity at its old place with everything it held', async () => {
    await deleteOffering();
    expect(await restore()).toEqual(restoredOne);
    expect(titlesAtFour()).toEqual(['Welcome', 'Worship', 'Offering', 'Sermon']);
    const made = only('Offering');
    expect(
      Object.fromEntries(['ACTIVITYTITLE', 'DURATION', 'SONGITEMID', 'PLATFORM', 'DESCRIPTION', 'SIBLINGKEY'].map((key) => [key, fakeRock.value(made.Id, key)])),
    ).toEqual({ ACTIVITYTITLE: '<p>Offering</p>', DURATION: '4', SONGITEMID: '77', PLATFORM: 'Sam Giver', DESCRIPTION: '<p>Buckets</p>', SIBLINGKEY: 'sib-4' });
    expect(made.ForeignKey).toBe(`v3op:ap-${FOUR}-${point()}-104`);
  });

  it('recreates a music activity with no song picked as music (issue 499)', async () => {
    fakeRock.setValue(104, 'SONGITEMID', '0');
    await deleteOffering();
    expect(await restore()).toEqual(restoredOne);
    expect(fakeRock.value(only('Offering').Id, 'SONGITEMID')).toBe('0');
  });

  it('gives back the music mark an activity had at the chosen version (issue 499)', async () => {
    fakeRock.setValue(104, 'SONGITEMID', '0');
    await save(104, 'DESCRIPTION', '<p>Buckets</p>', '<p>Bags</p>');
    const chosen = newest();
    await save(104, 'SONGITEMID', '0', '88');
    await deleteOffering();
    expect(await restore(chosen)).toEqual(restoredOne);
    expect(fakeRock.value(only('Offering').Id, 'SONGITEMID')).toBe('0');
  });

  it('gives an activity edited since the chosen version the values it had then', async () => {
    await save(104, 'DESCRIPTION', '<p>Buckets</p>', '<p>Bags</p>');
    const chosen = newest();
    await save(104, 'DESCRIPTION', '<p>Bags</p>', '<p>Envelopes</p>');
    await save(104, 'DURATION', '4', '9');
    await save(104, 'ACTIVITYTITLE', '<p>Offering</p>', '<p>Giving</p>');
    await apply({ id: 'offering', kind: 'delete', itemId: 4, title: '<p>Giving</p>', siblingKey: 'sib-4' });
    expect(await restore(chosen)).toEqual(restoredOne);
    const made = only('Offering');
    expect(['DESCRIPTION', 'DURATION', 'ACTIVITYTITLE'].map((key) => fakeRock.value(made.Id, key))).toEqual(['<p>Bags</p>', '4', '<p>Offering</p>']);
  });

  it('keeps the title an activity was deleted with when the chosen version had none', async () => {
    fakeRock.setValue(104, 'ACTIVITYTITLE', '');
    fakeRock.items.get(104)!.Title = '';
    await save(104, 'DESCRIPTION', '<p>Buckets</p>', '<p>Bags</p>');
    const chosen = newest();
    await save(104, 'ACTIVITYTITLE', '', '<p>Offering</p>');
    await deleteOffering();
    expect(await restore(chosen)).toEqual(restoredOne);
    const made = only('Offering').Id;
    expect([fakeRock.value(made, 'ACTIVITYTITLE'), fakeRock.value(made, 'DESCRIPTION')]).toEqual(['<p>Offering</p>', '<p>Bags</p>']);
  });

  it('leaves blank what was blank at the chosen version and filled afterwards', async () => {
    await save(104, 'SONGITEMID', '77', '');
    const chosen = newest();
    await save(104, 'SONGITEMID', '', '88');
    await save(104, 'AUDIO', '', '<p>Off</p>');
    await deleteOffering();
    expect(await restore(chosen)).toEqual(restoredOne);
    const made = only('Offering').Id;
    expect([fakeRock.value(made, 'AUDIO') ?? '', fakeRock.value(made, 'SONGITEMID') ?? '']).toEqual(['', '']);
  });

  it('keeps the deleted value where the one at the chosen version could not be saved', async () => {
    fakeRock.setValue(104, 'DURATION', '2000');
    await save(104, 'DESCRIPTION', '<p>Buckets</p>', '<p>Bags</p>');
    const chosen = newest();
    await save(104, 'DURATION', '2000', '4');
    await deleteOffering();
    expect(await restore(chosen)).toEqual(restoredOne);
    expect(fakeRock.value(only('Offering').Id, 'DURATION')).toBe('4');
  });

  it('gives the song the chosen version had, and keeps a value the store may have cut short', async () => {
    await save(104, 'DURATION', '4', '5');
    const chosen = newest();
    await save(104, 'SONGITEMID', '77', '88');
    const long = { ...store.log[store.log.length - 1], id: 998, revision: newest() + 1, field_key: 'DESCRIPTION', before_value: 'x'.repeat(10_000) };
    store.log.push(long);
    await deleteOffering();
    await restore(chosen);
    const made = only('Offering').Id;
    expect(fakeRock.value(made, 'SONGITEMID')).toBe('77');
    expect(fakeRock.value(made, 'DESCRIPTION')).toBe('<p>Buckets</p>');
  });

  it('puts two activities of one apply back in their old order', async () => {
    removeFromSource(3);
    await apply(DELETE_OFFERING, DELETE_SERMON);
    expect(titlesAtFour()).toEqual(['Welcome', 'Worship']);
    expect(await restore()).toEqual({ success: true, restored: 2, came: ['Offering', 'Sermon'], failed: [] });
    expect(titlesAtFour()).toEqual(['Welcome', 'Worship', 'Offering', 'Sermon']);
  });

  it('pressed twice, makes one copy and then counts nothing', async () => {
    await deleteOffering();
    await restore();
    const made = only('Offering');
    expect(await restore()).toEqual({ success: true, restored: 0, came: [], failed: [] });
    expect(await preview()).toEqual({ success: true, comingBack: [], back: { 104: made.Id } });
    only('Offering');
  });

  it('sent again after a call that stopped half way, finishes the same row', async () => {
    await deleteOffering();
    fakeRock.post = async (url, body) => {
      if (url === '/AttributeValues') throw new Error('socket hang up');
      return originals.post(url, body);
    };
    fakeRock.del = async () => {
      throw new Error('socket hang up');
    };
    expect(await restore()).toMatchObject({ restored: 0, failed: [{ title: 'Offering' }] });
    const half = only('Offering').Id;
    Object.assign(fakeRock, originals);
    expect(await preview()).toMatchObject({ comingBack: [104] });
    expect(await restore()).toEqual(restoredOne);
    expect(only('Offering').Id).toBe(half);
    expect(fakeRock.value(half, 'DESCRIPTION')).toBe('<p>Buckets</p>');
  });

  it('asked for by two people at once, makes one copy', async () => {
    await deleteOffering();
    const [first, second] = await Promise.all([restore(), restore()]);
    expect([first, second].every((r) => r.success && r.failed.length === 0)).toBe(true);
    only('Offering');
  });

  it('logs the values of a recreated activity once when two people ask at once', async () => {
    await save(101, 'DURATION', '5', '6');
    const chosen = newest();
    await save(104, 'DESCRIPTION', '<p>Buckets</p>', '<p>Bags</p>');
    await deleteOffering();
    await Promise.all([restore(chosen), restore(chosen)]);
    const made = only('Offering').Id;
    expect(store.log.filter((row) => row.item_id === made && row.field_key === 'DESCRIPTION')).toHaveLength(1);
  });

  it('does not take a row that already had the sibling key for the restored copy', async () => {
    await deleteOffering();
    fakeRock.addItem(FOUR, 105, 5, { ACTIVITYTITLE: '<p>Notices</p>', SIBLINGKEY: 'sib-4' }, 'Notices');
    expect(await preview()).toEqual({ success: true, comingBack: [104], back: {} });
  });

  it('says so when what an apply deleted cannot be read, and writes nothing', async () => {
    await deleteOffering();
    const readStore = global.fetch;
    global.fetch = (async (url: string, init?: RequestInit) =>
      String(url).includes('version_snapshots')
        ? ({ ok: false, status: 503, text: async () => '' } as Response)
        : readStore(url, init)) as typeof fetch;
    fakeRock.writes = [];
    const failure = { success: false, error: 'Could not check for deleted activities.' };
    expect(await preview()).toEqual(failure);
    expect(await restore()).toEqual(failure);
    expect(fakeRock.writes).toEqual([]);
  });

  it('brings back only what is really gone when an apply left one of two deletes', async () => {
    removeFromSource(3);
    refuseDelete(103);
    const outcomes = await apply(DELETE_OFFERING, DELETE_SERMON);
    expect(outcomes.map((o) => o.status)).toEqual(['saved', 'left']);
    Object.assign(fakeRock, originals);
    expect(await preview()).toEqual({ success: true, comingBack: [104], back: {} });
    expect(await restore()).toEqual(restoredOne);
    expect(only('Sermon').Id).toBe(103);
    expect(titlesAtFour()).toEqual(['Welcome', 'Worship', 'Offering', 'Sermon']);
  });

  it('leaves to Undo an activity the apply left for a lock, deleted by hand at once by the same person', async () => {
    removeFromSource(3);
    const lock = await acquireFieldLock(FOUR, 103, 'DURATION');
    const outcomes = await apply(DELETE_OFFERING, DELETE_SERMON);
    await lock!();
    expect(outcomes.map((o) => o.status)).toEqual(['saved', 'left']);
    expect(await deleteActivity({ channelId: FOUR, itemId: 103 })).toMatchObject({ status: 'saved' });
    expect(await preview()).toEqual({ success: true, comingBack: [104], back: {} });
    expect(await restore()).toEqual(restoredOne);
    expect(titlesAtFour()).toEqual(['Welcome', 'Worship', 'Offering']);
  });

  it('brings back a delete linked to the apply however long after the apply-point it was logged', async () => {
    fakeRock.del = async (url) => {
      store.clock.offsetMs = 10 * 60_000;
      return originals.del(url);
    };
    await deleteOffering();
    expect(await preview()).toMatchObject({ comingBack: [104] });
  });

  it('brings back what each of two applies in a row deleted', async () => {
    await deleteOffering();
    const first = point();
    removeFromSource(3);
    await apply(DELETE_SERMON);
    expect(await preview()).toMatchObject({ comingBack: [103] });
    expect(await restore(first)).toEqual({ success: true, restored: 2, came: ['Sermon', 'Offering'], failed: [] });
    expect(titlesAtFour()).toEqual(['Welcome', 'Worship', 'Offering', 'Sermon']);
  });

  it('does not take an activity that left without a delete entry, but was edited after the apply, for an applied delete', async () => {
    removeFromSource(3);
    refuseDelete(103);
    await apply(DELETE_OFFERING, DELETE_SERMON);
    Object.assign(fakeRock, originals);
    await save(103, 'DURATION', '35', '40');
    fakeRock.items.delete(103);
    expect(await preview()).toEqual({ success: true, comingBack: [104], back: {} });
  });

  it('recreates a delete that happened but never made it into the log', async () => {
    store.faults.append = (entries) => entries.some((e) => e.field_key === 'activity');
    await deleteOffering();
    delete store.faults.append;
    expect(store.log.map((row) => row.field_key)).toEqual(['apply-point']);
    expect(await restore()).toEqual(restoredOne);
    only('Offering');
  });

  it('leaves a delete made outside any apply', async () => {
    await save(101, 'DURATION', '5', '6');
    const chosen = newest();
    await deleteActivity({ channelId: FOUR, itemId: 104 });
    expect(await preview(chosen)).toEqual({ success: true, comingBack: [], back: {} });
  });

  it('brings nothing back for a version saved after the delete', async () => {
    await deleteOffering();
    await save(101, 'DURATION', '5', '6');
    expect(await preview(newest())).toEqual({ success: true, comingBack: [], back: {} });
    expect(await preview(newest() - 1)).toEqual({ success: true, comingBack: [], back: {} });
  });

  it('does not bring back an activity added after the chosen version', async () => {
    await save(101, 'DURATION', '5', '6');
    const before = newest();
    store.log.push({ ...store.log[0], id: 999, revision: before + 1, item_id: 104, field_key: 'activity', before_value: null, after_value: 'Offering' });
    await deleteOffering();
    expect(await preview(before)).toEqual({ success: true, comingBack: [], back: {} });
    expect(await preview()).toMatchObject({ comingBack: [104] });
  });

  it('makes one copy when an apply has since deleted the restored one', async () => {
    await deleteOffering();
    const first = point();
    await restore(first);
    await apply(DELETE_OFFERING);
    expect(copiesAtFour('Offering')).toHaveLength(0);
    expect(await restore(first)).toEqual(restoredOne);
    only('Offering');
  });

  /** 4PM's sermon deleted by an apply, restored, then deleted by a second apply. */
  async function appliedAwayTwice() {
    removeFromSource(3);
    await apply(DELETE_SERMON);
    const first = point();
    await restore(first);
    const middle = only('Sermon').Id;
    await apply(DELETE_SERMON);
    return { first, middle, second: point() };
  }

  it('makes no second copy of an activity that came back, was applied away and came back again', async () => {
    const { first, middle, second } = await appliedAwayTwice();
    await restore(second);
    const copy = only('Sermon').Id;
    expect(await preview(first)).toEqual({ success: true, comingBack: [], back: { 103: copy, [middle]: copy } });
    expect(await restore(first)).toEqual({ success: true, restored: 0, came: [], failed: [] });
    expect(only('Sermon').Id).toBe(copy);
  });

  it('makes one copy when two people restore two versions of the same activity at once', async () => {
    const { first, second } = await appliedAwayTwice();
    await Promise.all([restore(first), restore(second)]);
    only('Sermon');
  });

  /** Restores `revision` and stops after the values are saved, before the copy is marked done. */
  async function halfRestore(revision: number) {
    let crashed = false;
    fakeRock.patch = async (url, body: any) => {
      if (body && 'ForeignKey' in body) { crashed = true; throw new Error('Rock is down'); }
      return originals.patch(url, body);
    };
    fakeRock.get = async (url, params) => {
      if (crashed) throw new Error('Rock is down');
      return originals.get(url, params);
    };
    expect(await restore(revision)).toMatchObject({ restored: 0 });
    Object.assign(fakeRock, originals);
  }

  const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

  it.each([
    ['a stored key with a name', () => fakeRock.setValue(104, 'PLATFORM', KEY, 'Jo Leader'), 'latest first', 'Sam Giver'],
    ['a name with a stored key', () => fakeRock.setValue(104, 'PLATFORM', KEY, 'Jo Leader'), 'older first', KEY],
    ['a stored key with no name', () => fakeRock.setValue(104, 'PLATFORM', KEY), 'latest first', 'Sam Giver'],
    ['a name with a blank', () => fakeRock.setValue(104, 'PLATFORM', ''), 'older first', ''],
  ])('writes a person cell of a half-made copy: %s', async (_label, deletedWith, order, expected) => {
    await save(101, 'DURATION', '5', '6');
    const older = newest();
    await save(104, 'PLATFORM', 'Sam Giver', 'Temp');
    deletedWith();
    await deleteOffering();
    const latest = point();
    const [first, second] = order === 'latest first' ? [latest, older] : [older, latest];
    await halfRestore(first);
    expect(await restore(second)).toEqual(restoredOne);
    expect(fakeRock.value(only('Offering').Id, 'PLATFORM') ?? '').toBe(expected);
  });

  it('writes nothing more once a restored copy is marked done', async () => {
    await save(101, 'DURATION', '5', '6');
    const older = newest();
    await save(104, 'DURATION', '4', '10');
    await save(104, 'DESCRIPTION', '<p>Buckets</p>', '<p>Bags</p>');
    await deleteOffering();
    fakeRock.writes = [];
    expect(await restore(older)).toEqual(restoredOne);
    const writes = fakeRock.dataWrites();
    const done = writes.findIndex((w) => w.method === 'PATCH' && Boolean((w.body as { ForeignKey?: string }).ForeignKey));
    expect(done).toBeGreaterThan(0);
    expect(writes.slice(done + 1)).toEqual([]);
  });

  it('gives a half-made copy the values of the version restored next', async () => {
    await save(101, 'DURATION', '5', '6');
    const older = newest();
    await save(104, 'DURATION', '4', '10');
    await deleteOffering();
    let crashed = false;
    fakeRock.patch = async (url, body: any) => {
      if (body && 'ForeignKey' in body) { crashed = true; throw new Error('Rock is down'); }
      return originals.patch(url, body);
    };
    fakeRock.get = async (url, params) => {
      if (crashed) throw new Error('Rock is down');
      return originals.get(url, params);
    };
    expect(await restore(older)).toMatchObject({ restored: 0 });
    Object.assign(fakeRock, originals);
    expect(fakeRock.value(only('Offering').Id, 'DURATION')).toBe('4');
    expect(await restore()).toEqual(restoredOne);
    const made = only('Offering').Id;
    expect(fakeRock.value(made, 'DURATION')).toBe('10');
    // The log says what the copy held before the write, so a later version knows it.
    expect(store.log.filter((row) => row.item_id === made && row.field_key === 'DURATION').map((row) => [row.before_value, row.after_value])).toEqual([
      ['10', '4'],
      ['4', '10'],
    ]);
  });

  it('does not take a row made before the apply, under the same sibling key, for the restored copy', async () => {
    await save(101, 'DURATION', '5', '6');
    store.log.push({ ...store.log[0], id: 999, item_id: 105, field_key: 'activity', before_value: null, after_value: 'Notices' });
    await deleteOffering();
    fakeRock.addItem(FOUR, 105, 5, { ACTIVITYTITLE: '<p>Notices</p>', SIBLINGKEY: 'sib-4' }, 'Notices');
    expect(await preview()).toEqual({ success: true, comingBack: [104], back: {} });
  });

  it('judges a lost delete by the latest apply that listed the activity', async () => {
    removeFromSource(3);
    refuseDelete(103);
    await apply(DELETE_SERMON);
    Object.assign(fakeRock, originals);
    store.faults.append = (entries) => entries.some((e) => e.field_key === 'activity');
    await apply(DELETE_SERMON);
    delete store.faults.append;
    expect(await preview()).toMatchObject({ comingBack: [103] });
  });

  it('counts a creation logged only as a title as made after the version', async () => {
    await save(101, 'DURATION', '5', '6');
    const before = newest();
    store.log.push({ ...store.log[0], id: 999, revision: before + 1, item_id: 104, field_key: 'ACTIVITYTITLE', before_value: null, after_value: '<p>Offering</p>' });
    await deleteOffering();
    expect(await preview(before)).toEqual({ success: true, comingBack: [], back: {} });
  });

  it('leaves to Undo a restored copy the apply meant to delete and did not', async () => {
    removeFromSource(3);
    await apply(DELETE_SERMON);
    await restore();
    const copy = only('Sermon').Id;
    const between = newest();
    refuseDelete(copy);
    expect((await apply(DELETE_SERMON)).map((o) => o.status)).toEqual(['left']);
    Object.assign(fakeRock, originals);
    expect(await deleteActivity({ channelId: FOUR, itemId: copy })).toMatchObject({ status: 'saved' });
    expect(await preview(between)).toEqual({ success: true, comingBack: [], back: {} });
  });

  it('takes an activity Undo put back, under its sibling key, for the one to restore', async () => {
    await deleteOffering();
    const snapshot = {
      title: '<p>Offering</p>', durationMinutes: 4, songItemId: 77, afterItemId: 102, position: 2,
      attributeValues: { ACTIVITYTITLE: '<p>Offering</p>', SIBLINGKEY: 'sib-4' },
    };
    expect(await restoreActivity({ channelId: FOUR, snapshot })).toMatchObject({ status: 'saved' });
    const putBack = only('Offering').Id;
    expect(await preview()).toEqual({ success: true, comingBack: [], back: { 104: putBack } });
    expect(await restore()).toEqual({ success: true, restored: 0, came: [], failed: [] });
    expect(only('Offering').Id).toBe(putBack);
  });

  it('makes no second copy of a restored one deleted by hand and put back with Undo, twice over (issue 480)', async () => {
    // Without a sibling key, only the marker says which activity it was.
    fakeRock.setValue(104, 'SIBLINGKEY', '');
    await deleteOffering();
    const applied = point();
    expect(await restore(applied)).toEqual(restoredOne);
    for (const requestKey of ['3f0c2a5e-1111-4222-8333-944445555666', 'undo-again']) {
      const deleted = await deleteActivity({ channelId: FOUR, itemId: only('Offering').Id });
      if (deleted.status !== 'saved') throw new Error('not deleted');
      expect(deleted.restore.restoredFrom).toEqual({ point: applied, itemId: 104 });
      const back = await restoreActivity({ channelId: FOUR, snapshot: deleted.restore, requestKey });
      const again = await restoreActivity({ channelId: FOUR, snapshot: deleted.restore, requestKey });
      expect(again).toMatchObject({ status: 'saved', itemId: (back as { itemId: number }).itemId });
      const putBack = only('Offering');
      expect(putBack.ForeignKey!.length).toBeLessThanOrEqual(100);
      expect(await restore(applied)).toEqual({ success: true, restored: 0, came: [], failed: [] });
      expect(only('Offering').Id).toBe(putBack.Id);
    }
  });

  it('gives an ordinary deleted activity no such mark', async () => {
    const deleted = await deleteActivity({ channelId: FOUR, itemId: 104 });
    expect(deleted).toMatchObject({ status: 'saved' });
    expect((deleted as { restore: object }).restore).not.toHaveProperty('restoredFrom');
  });

  it('says a half-made copy did not come back when a value of the chosen version cannot be written', async () => {
    await save(101, 'DURATION', '5', '6');
    const older = newest();
    await save(104, 'DURATION', '4', '10');
    await deleteOffering();
    await halfRestore(older);
    fakeRock.patch = async (url, body) => {
      if (url.startsWith('/AttributeValues/')) throw new Error('Rock API error: 500');
      return originals.patch(url, body);
    };
    expect(await restore()).toEqual({ success: true, restored: 0, came: [], failed: [{ title: 'Offering', error: expect.any(String) }] });
    expect(fakeRock.value(only('Offering').Id, 'DURATION')).toBe('4');
  });

  it('says which activity did not come back', async () => {
    removeFromSource(3);
    await apply(DELETE_OFFERING, DELETE_SERMON);
    fakeRock.post = async (url, body: any) => {
      if (url === '/ContentChannelItems' && body.Title === 'Sermon') throw new Error('Rock API error: 500');
      return originals.post(url, body);
    };
    expect(await restore()).toEqual({ success: true, restored: 1, came: ['Offering'], failed: [{ title: 'Sermon', error: 'Rock could not be reached.' }] });
    only('Offering');
  });

  it('reads nothing from Rock on a runsheet no apply touched', async () => {
    await save(101, 'DURATION', '5', '6');
    fakeRock.reads = [];
    expect(await previewAppliedDeletes({ channelId: NINE, revision: 0 })).toEqual({ success: true, comingBack: [], back: {} });
    expect(fakeRock.reads).not.toContain('/ContentChannelItems');
  });
});

describe('restoreAppliedDeletes by a caller who may not write', () => {
  it('is refused before any snapshot is read, asks for no lock and writes nothing; a preview still answers', async () => {
    await deleteOffering();
    const lock = jest.spyOn(fieldLock, 'acquireFieldLock');
    const before = titlesAtFour();
    const reader = { ...editorSession('MNL'), personId: 1, personIds: [1] } as never;
    store.reads.length = 0;
    fakeRock.writes = [];
    expect(await runAsCaller(reader, () => restore())).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    expect(store.reads).toEqual([]);
    expect(lock).not.toHaveBeenCalled();
    expect(fakeRock.writes).toEqual([]);
    expect(titlesAtFour()).toEqual(before);
    expect(await runAsCaller(reader, () => preview())).toEqual({ success: true, comingBack: [104], back: {} });
  });
});
