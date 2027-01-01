/** A service's song key (runsheet 251) on every path that writes or copies a row, against a fake Rock. */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import * as fieldLock from '@/lib/v3/fieldLock';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { canRecreate } from '../v3/apply/restorable';
import { fakeRedis } from '../v3/services/testRock';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { buildTemplateCopyRows } from '@/lib/v3/templates/copy';
import { planRestore } from '@/v3/history/model';
import { runWrites } from '@/v3/history/restore';
import { getV3StoreConfig } from '../v3/internal/postgrestClient';
import { fetchChannelChangeLog } from '../v3/internal/storeRepository';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import type { ApplyChange } from '@/lib/v3/apply/types';
import type { SaveDraftInput } from '@/lib/v3/plan/draft/types';
import type { RunsheetItemRow } from '@/types/Runsheet';
import { fakeDataCache } from '../v3/plan/__fixtures__/fakeDataCache';
import { ATTRIBUTES, configureStore, editorSession, fakeRock, isItemRead, seedRunsheets, unconfigureStore } from '../v3/plan/__fixtures__/fakeRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('../v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/rockCreateServiceRunsheet', () => ({ rockCreateServiceRunsheet: jest.fn() }));
jest.mock('@/server-actions/v3/internal/runsheetChannelList', () => ({
  fetchAllRunsheetChannels: jest.fn(async () => {
    const { fakeRock: rock } = jest.requireActual<any>('../v3/plan/__fixtures__/fakeRock');
    return [...rock.channels.values()];
  }),
}));

import { duplicateServiceRunsheetInternal } from '../internal/duplicateServiceRunsheet';
import { rockBulkSaveRunsheetItems } from '../rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '../rockGetRunsheetDetails';
import { applyToTarget, readApplyTarget } from '../v3/apply';
import { loadSharedPlanDetails } from '../v3/internal/sharedPlanSource';
import { deleteActivity, duplicateActivity, restoreActivity } from '../v3/plan/activities';
import { saveDraft } from '../v3/plan/saveDraft';
import { saveField } from '../v3/plan/saveField';
import { v3SaveRunsheetWithHistory } from '../v3/store/saveWithChangeLog';
import { createService } from '../v3/services/createService';
import { applyCopyFrom, applyCopyRows, previewCopyFrom, previewCopyRows } from '@/v3/actions/server/copyRows';

const TEN = 42;
const FOUR = 43;
const SONG_A = 555;
const SONG_B = 556;
/** The library song itself, in content channel 18, with its own key. */
const LIBRARY = 18;
const KEYS_ATTRIBUTE = { Id: 7100, Key: 'SONGKEYS', Name: 'Song keys', FieldTypeId: 1 };
const KEYS_ID = KEYS_ATTRIBUTE.Id;
const SONG_ID = 7002;
const originals = { get: fakeRock.get, post: fakeRock.post, patch: fakeRock.patch };
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

let store: ReturnType<typeof configureStore>;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  ATTRIBUTES.push(KEYS_ATTRIBUTE);
  seedRunsheets();
  fakeRock.addChannel(LIBRARY, 'Songs');
  fakeRock.addItem(LIBRARY, SONG_A, 1, { ACTIVITYTITLE: 'Manger Throne', SONGKEYS: 'G' });
  fakeRock.addChannel(FOUR, 'MNL Service // August 16, 2026 // 4PM');
  fakeRock.addItem(FOUR, 102, 1, { ACTIVITYTITLE: '<p>Worship</p>', DURATION: '20' }, 'Worship');
  fakeRock.setValue(2, 'SONGKEYS', 'Bb-B');
  store = configureStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  const at = ATTRIBUTES.indexOf(KEYS_ATTRIBUTE);
  if (at >= 0) ATTRIBUTES.splice(at, 1);
  Object.assign(fakeRock, originals);
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  unconfigureStore();
  jest.restoreAllMocks();
});

/** Serves the version snapshots the store was sent: what a resent Save reads to know what it recorded. */
function serveSnapshots() {
  const recordingFetch = global.fetch;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes('version_snapshots')) return recordingFetch(url, init);
    const rows = store.appended.flatMap((body, n) =>
      body.p_snapshot
        ? [{ id: n + 1, channel_id: body.p_channel_id, revision: n + 1, actor_person_id: body.p_actor_person_id, snapshot: body.p_snapshot }]
        : [],
    );
    return { ok: true, status: 200, text: async () => JSON.stringify(rows.reverse()) } as Response;
  }) as typeof fetch;
}

/** The library song is untouched, and nothing was sent to it or to its channel. */
function libraryUntouched() {
  expect(fakeRock.value(SONG_A, 'SONGKEYS')).toBe('G');
  const sent = fakeRock.dataWrites().filter((write) => {
    const body = (write.body ?? {}) as { ContentChannelId?: number; EntityId?: number };
    const valueId = /^\/AttributeValues\/(\d+)$/.exec(write.url)?.[1];
    const entity = body.EntityId ?? fakeRock.values.find((value) => value.Id === Number(valueId))?.EntityId;
    return body.ContentChannelId === LIBRARY || write.url === `/ContentChannelItems/${SONG_A}` || entity === SONG_A;
  });
  expect(sent).toEqual([]);
}

const recorded = () => store.appended.map((body) => body.p_entries.map((entry: any) => [entry.field_key, entry.before_value, entry.after_value]));
const field = (itemId: number, key: string, baseValue: string, value: string) => ({ itemId, field: key, baseValue, value });
const draft = (patch: Partial<SaveDraftInput>): SaveDraftInput => ({
  channelId: TEN, saveKey: 'keys-1', baseOrder: [1, 2, 3], fields: [], newRows: [], groups: [], moves: [], deletes: [], ...patch,
});
const rowOf = (channelId: number, title: string, not: number[] = []) =>
  fakeRock.channelItems(channelId).find((item) => item.Title === title && !not.includes(item.Id))!.Id;

async function plan(channelId = TEN) {
  const { details } = await loadSharedPlanDetails(channelId, true);
  return buildServicePlan({ details, canEdit: true, roster: null });
}

describe('the field', () => {
  it('is offered only when Rock has it, and its value is never a column', async () => {
    const shown = await plan();
    expect(shown.songKeysEnabled).toBe(true);
    expect(shown.activities[1]).toMatchObject({ songKeys: 'Bb-B' });
    expect(shown.activities.map((activity) => activity.fields.SONGKEYS)).toEqual(['', 'Bb-B', '']);
    const classic = (await rockGetRunsheetDetails(TEN)).data!;
    expect(classic.songKeysEnabled).toBe(true);
    expect(classic.items[1].attributeValues.SONGKEYS).toBe('Bb-B');
    expect([...classic.columns, ...shown.columns].map((column) => column.key)).not.toContain('SONGKEYS');
  });

  it('without it nothing offers or writes a key', async () => {
    ATTRIBUTES.splice(ATTRIBUTES.indexOf(KEYS_ATTRIBUTE), 1);
    fakeRock.values = fakeRock.values.filter((value) => value.AttributeId !== KEYS_ID);
    const shown = await plan();
    expect(shown.songKeysEnabled).toBeUndefined();
    expect(shown.activities[1].fields).not.toHaveProperty('SONGKEYS');
    expect(await saveField({ channelId: TEN, ...field(2, 'SONGKEYS', '', 'E') })).toMatchObject({ status: 'failed', error: 'This field cannot be edited.' });
    expect(await saveDraft(draft({ fields: [field(2, 'SONGKEYS', '', 'E')] }))).toMatchObject({ status: 'failed' });
    expect(await saveField({ channelId: TEN, ...field(2, 'SONGITEMID', '555', '556') })).toMatchObject({ status: 'saved' });
    expect(fakeRock.values.filter((value) => value.AttributeId === KEYS_ID)).toEqual([]);
  });
});

describe('what the server takes', () => {
  it.each(['H', 'e', 'E - F', 'E-', 'E,F', 'Cb', 'G#'])('refuses %j on saveField, saveDraft, new rows and a browser save', async (value) => {
    expect(await saveField({ channelId: TEN, ...field(2, 'SONGKEYS', 'Bb-B', value) })).toMatchObject({ status: 'failed', reason: 'rejected', error: 'Invalid song key.' });
    expect(await saveDraft(draft({ fields: [field(2, 'SONGKEYS', 'Bb-B', value)] }))).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(await saveDraft(draft({ newRows: [{ clientId: 'n1', afterItemId: 1, title: 'New', durationMinutes: 1, attributeValues: { SONGKEYS: value } }] })))
      .toMatchObject({ status: 'failed', reason: 'rejected' });
    const row = { id: 2, title: 'Worship', order: 2, duration: 20, attributeValues: { SONGKEYS: value }, changedKeys: ['SONGKEYS'] };
    expect(await v3SaveRunsheetWithHistory({ channelId: TEN, items: [row], deletedItemIds: [] })).toMatchObject({ success: false });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('takes one key, several and none, and an older stored value back', async () => {
    for (const [base, value] of [['Bb-B', 'F#m'], ['F#m', 'Bb-B-C'], ['Bb-B-C', '']]) {
      expect(await saveField({ channelId: TEN, ...field(2, 'SONGKEYS', base, value) })).toMatchObject({ status: 'saved' });
      expect(fakeRock.value(2, 'SONGKEYS')).toBe(value);
    }
    expect(await saveField({ channelId: TEN, ...field(2, 'SONGKEYS', '', 'Ab'), restoring: true })).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('Ab');
    libraryUntouched();
  });

  it('refuses a restore of a value that is not from the list, and reports it', async () => {
    const write = { channelId: TEN, ...field(2, 'SONGKEYS', 'Bb-B', 'capo 2'), restoring: true };
    expect(await saveField(write)).toMatchObject({ status: 'failed', reason: 'rejected', error: 'Invalid song key.' });
    expect(await runWrites([write], saveField)).toMatchObject({ saved: 0, refused: [{ reason: 'rejected' }] });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([
    ['a new row', { id: 'new-1', isNew: true, attributeValues: { SONGKEYS: 'capo 2' } }],
    ['a row that names its key', { id: 2, attributeValues: { SONGKEYS: 'H' }, changedKeys: ['SONGKEYS'] }],
    ['a row removed from Rock and made again', { id: 999, attributeValues: { SONGKEYS: 'H' } }],
  ])('is refused by the bulk save for %s before any write', async (_label, patch) => {
    const row = { title: 'Worship', order: 2, duration: 20, ...patch } as RunsheetItemRow;
    expect(await rockBulkSaveRunsheetItems(TEN, [row], [1], undefined, 'New subtitle')).toEqual({ success: false, error: 'Invalid song key.' });
    expect(fakeRock.writes).toEqual([]);
  });

  it('does not let apply delete an activity whose key could not be written again', () => {
    const snapshot = { title: '<p>Worship</p>', durationMinutes: 5, songItemId: SONG_A, attributeValues: {}, afterItemId: null, position: 0 };
    expect(canRecreate({ ...snapshot, attributeValues: { SONGKEYS: 'Bb-B' } })).toBe(true);
    expect(canRecreate({ ...snapshot, attributeValues: { SONGKEYS: 'capo 2' } })).toBe(false);
  });

  it('leaves both locks free when taking the key lock fails', async () => {
    const real = fieldLock.acquireFieldLock;
    jest.spyOn(fieldLock, 'acquireFieldLock').mockImplementation(async (channelId, itemId, key) => {
      if (key === 'SONGKEYS') throw new Error('Redis is down.');
      return real(channelId, itemId, key);
    });
    expect(await saveField({ channelId: TEN, ...field(2, 'SONGITEMID', '555', '556') })).toMatchObject({ status: 'failed' });
    jest.restoreAllMocks();
    const again = await acquireFieldLock(TEN, 2, 'SONGITEMID');
    expect(again).not.toBeNull();
    await again!();
  });
});

describe('a song change', () => {
  it.each(['556', ''])('through saveField to %j clears the key, in one version with both', async (song) => {
    expect(await saveField({ channelId: TEN, ...field(2, 'SONGITEMID', '555', song) })).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('');
    expect(recorded()).toEqual([[['SONGITEMID', '555', song], ['SONGKEYS', 'Bb-B', '']]]);
    libraryUntouched();
  });

  it('that Rock refuses leaves the song with its key', async () => {
    const songValue = fakeRock.values.find((value) => value.EntityId === 2 && value.AttributeId === SONG_ID)!.Id;
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${songValue}`) throw new Error('Rock API error: 500');
      return originals.patch(url, body);
    };
    expect(await saveField({ channelId: TEN, ...field(2, 'SONGITEMID', '555', '556') })).toMatchObject({ status: 'failed' });
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['555', 'Bb-B']);
    const classic = { id: 2, title: 'Worship', order: 2, duration: 20, songItemId: SONG_B, attributeValues: {}, changedKeys: ['SONGITEMID'] };
    expect(await rockBulkSaveRunsheetItems(TEN, [classic], [])).toMatchObject({ success: false });
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['555', 'Bb-B']);
  });

  it('that Rock stores before it answers with an error leaves the key off the new song', async () => {
    const songValue = fakeRock.values.find((value) => value.EntityId === 2 && value.AttributeId === SONG_ID)!.Id;
    fakeRock.patch = async (url, body) => {
      const answer = await originals.patch(url, body);
      if (url === `/AttributeValues/${songValue}`) throw new Error('Rock API error: 500');
      return answer;
    };
    const classic = { id: 2, title: 'Worship', order: 2, duration: 20, songItemId: SONG_B, attributeValues: {}, changedKeys: ['SONGITEMID'] };
    await rockBulkSaveRunsheetItems(TEN, [classic], []);
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['556', '']);
    fakeRock.setValue(2, 'SONGITEMID', '555');
    fakeRock.setValue(2, 'SONGKEYS', 'Bb-B');
    await saveField({ channelId: TEN, ...field(2, 'SONGITEMID', '555', '556') });
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['556', '']);
    fakeRock.setValue(2, 'SONGITEMID', '555');
    fakeRock.setValue(2, 'SONGKEYS', 'Bb-B');
    await saveDraft(draft({ fields: [field(2, 'SONGITEMID', '555', '556')] }));
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['556', '']);
  });

  it('cut off after the key was cleared puts the key back', async () => {
    const keyValue = fakeRock.values.find((value) => value.EntityId === 2 && value.AttributeId === KEYS_ID)!;
    const lost = async () => {
      if (keyValue.Value === '') throw new Error('Lease lost.');
    };
    const classic = { id: 2, title: 'Worship', order: 2, duration: 20, songItemId: SONG_B, attributeValues: {}, changedKeys: ['SONGITEMID'] };
    await rockBulkSaveRunsheetItems(TEN, [classic], [], undefined, undefined, undefined, undefined, lost);
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['555', 'Bb-B']);

    // A draft Save that runs out of time right after the clear.
    const real = Date.now.bind(Date);
    let skew = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => real() + skew);
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${keyValue.Id}` && body.Value === '') skew = 3_600_000;
      return originals.patch(url, body);
    };
    expect(await saveDraft(draft({ fields: [field(2, 'SONGITEMID', '555', '556')] }))).toMatchObject({ status: 'partial' });
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['555', 'Bb-B']);
  });

  it('that stores neither the song nor the key back is still written by the next send', async () => {
    serveSnapshots();
    const value = (attribute: number) => fakeRock.values.find((one) => one.EntityId === 2 && one.AttributeId === attribute)!.Id;
    const [songValue, keyValue] = [value(SONG_ID), value(KEYS_ID)];
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${songValue}` || (url === `/AttributeValues/${keyValue}` && body.Value)) throw new Error('Rock API error: 500');
      return originals.patch(url, body);
    };
    const input = draft({ fields: [field(2, 'SONGITEMID', '555', '556')] });
    expect(await saveDraft(input)).toMatchObject({ status: 'partial' });
    // The clear is in the version, so it can be put back.
    expect(recorded()).toEqual([[['SONGKEYS', 'Bb-B', '']]]);
    fakeRock.patch = originals.patch;
    expect(await saveDraft(input)).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'SONGITEMID')).toBe('556');
  });

  it.each([
    ['another key', 'E'],
    ['the same key', 'Bb-B'],
  ])('with %s that Rock refuses once the song is in records the clear and writes the key on the next send', async (_label, key) => {
    const keyValue = fakeRock.values.find((one) => one.EntityId === 2 && one.AttributeId === KEYS_ID)!.Id;
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${keyValue}` && body.Value) throw new Error('Rock API error: 500');
      return originals.patch(url, body);
    };
    const input = draft({ fields: [field(2, 'SONGITEMID', '555', '556'), field(2, 'SONGKEYS', 'Bb-B', key)] });
    expect(await saveDraft(input)).toMatchObject({ status: 'partial' });
    expect(recorded()).toEqual([[['SONGITEMID', '555', '556'], ['SONGKEYS', 'Bb-B', '']]]);
    fakeRock.patch = originals.patch;
    expect(await saveDraft(input)).toMatchObject({ status: 'saved' });
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['556', key]);
  });

  it('waits while someone is saving the key', async () => {
    const held = await acquireFieldLock(TEN, 2, 'SONGKEYS');
    expect(await saveField({ channelId: TEN, ...field(2, 'SONGITEMID', '555', '556') })).toMatchObject({ status: 'failed' });
    expect(await saveDraft(draft({ fields: [field(2, 'SONGITEMID', '555', '556')] }))).toMatchObject({ status: 'failed' });
    expect(fakeRock.dataWrites()).toEqual([]);
    await held!();
  });

  it('in a draft clears the key, and the answer carries both for Undo', async () => {
    const result = await saveDraft(draft({ fields: [field(2, 'SONGITEMID', '555', '556')] }));
    expect(result).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('');
    expect((result as { changes: unknown[] }).changes).toEqual([
      expect.objectContaining({ field: 'SONGITEMID', before: '555', after: '556' }),
      expect.objectContaining({ field: 'SONGKEYS', fieldKind: 'songKeys', before: 'Bb-B', after: '' }),
    ]);
    expect(recorded()).toEqual([[['SONGITEMID', '555', '556'], ['SONGKEYS', 'Bb-B', '']]]);
    libraryUntouched();
  });

  const song = field(2, 'SONGITEMID', '555', '556');
  it.each([
    ['another key, named last', [song, field(2, 'SONGKEYS', 'Bb-B', 'E')], 'E'],
    ['another key, named first', [field(2, 'SONGKEYS', 'Bb-B', 'E'), song], 'E'],
    ['the same key, named last', [song, field(2, 'SONGKEYS', 'Bb-B', 'Bb-B')], 'Bb-B'],
    ['the same key, named first', [field(2, 'SONGKEYS', 'Bb-B', 'Bb-B'), song], 'Bb-B'],
  ])('with %s in the same draft ends with that key stored', async (_label, fields, key) => {
    expect(await saveDraft(draft({ fields }))).toMatchObject({ status: 'saved', conflicts: [] });
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['556', key]);
    // Song first, so putting the version back writes them in that order.
    expect(recorded()).toEqual([[['SONGITEMID', '555', '556'], ['SONGKEYS', 'Bb-B', key]]]);
  });

  it('stores keys before changing any titles when a save runs out of time', async () => {
    const keyValue = fakeRock.values.find((one) => one.EntityId === 2 && one.AttributeId === KEYS_ID)!.Id;
    const oldTitle = fakeRock.value(2, 'ACTIVITYTITLE')!;
    const real = Date.now.bind(Date);
    let skew = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => real() + skew);
    fakeRock.patch = async (url, body) => {
      const result = await originals.patch(url, body);
      if (url === `/AttributeValues/${keyValue}` && body.Value === 'E') skew = 3_600_000;
      return result;
    };
    const result = await saveDraft(draft({ fields: [field(2, 'ACTIVITYTITLE', oldTitle, 'Changed'), field(2, 'SONGKEYS', 'Bb-B', 'E')] }));
    expect(result).toMatchObject({ status: 'partial' });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('E');
    expect(fakeRock.value(2, 'ACTIVITYTITLE')).toBe(oldTitle);
  });

  it('leaves the title alone when Rock refuses its key', async () => {
    const id = fakeRock.values.find((one) => one.EntityId === 2 && one.AttributeId === KEYS_ID)!.Id;
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${id}` && body.Value === 'E') throw new Error('Rock API error: 500');
      return originals.patch(url, body);
    };
    const oldTitle = fakeRock.value(2, 'ACTIVITYTITLE')!;
    const result = await saveDraft(draft({ fields: [field(2, 'ACTIVITYTITLE', oldTitle, 'Changed'), field(2, 'SONGKEYS', 'Bb-B', 'E')] }));
    expect(result).toMatchObject({ status: 'partial' });
    expect(fakeRock.value(2, 'ACTIVITYTITLE')).toBe(oldTitle);
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('Bb-B');
  });

  it('checks the song a key belongs to for draft and field saves', async () => {
    const key = { ...field(2, 'SONGKEYS', 'Bb-B', 'E'), songItemId: SONG_B };
    expect(await saveDraft(draft({ fields: [key] }))).toMatchObject({ status: 'review', conflicts: [expect.objectContaining({ field: 'SONGKEYS' })] });
    expect(await saveField({ channelId: TEN, ...key })).toMatchObject({ status: 'conflict' });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('Bb-B');
    expect(await saveField({ channelId: TEN, ...key, songItemId: SONG_A })).toMatchObject({ status: 'saved' });
  });

  it('saves a title when Rock already holds the requested key', async () => {
    const oldTitle = fakeRock.value(2, 'ACTIVITYTITLE')!;
    const fields = [field(2, 'ACTIVITYTITLE', oldTitle, 'Changed'), field(2, 'SONGKEYS', '', 'Bb-B')];
    expect(await saveDraft(draft({ fields }))).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'ACTIVITYTITLE')).toBe('Changed');
  });

  it.each(['0', ''])('accepts a null song id when Rock holds %j', async (songId) => {
    fakeRock.setValue(2, 'SONGITEMID', songId);
    const key = { ...field(2, 'SONGKEYS', 'Bb-B', 'E'), songItemId: null };
    expect(await saveDraft(draft({ fields: [key] }))).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('E');
  });

  it('checks the song after the same draft changes it', async () => {
    const key = { ...field(2, 'SONGKEYS', 'Bb-B', 'E'), songItemId: SONG_B };
    expect(await saveDraft(draft({ fields: [key, song] }))).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('E');
  });

  it('refuses a key when its named song differs after this Save changes the song', async () => {
    const key = { ...field(2, 'SONGKEYS', 'Bb-B', 'E'), songItemId: SONG_A };
    const result = await saveDraft(draft({ fields: [key, song] }));
    expect(result).toMatchObject({ status: 'partial', conflicts: [expect.objectContaining({ field: 'SONGKEYS' })] });
    expect(fakeRock.value(2, 'SONGITEMID')).toBe('556');
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('');
  });

  it('that links a first song keeps the key the draft names', async () => {
    const fields = [field(3, 'SONGKEYS', '', 'D'), field(3, 'SONGITEMID', '', '556')];
    expect(await saveDraft(draft({ fields }))).toMatchObject({ status: 'saved' });
    expect([fakeRock.value(3, 'SONGITEMID'), fakeRock.value(3, 'SONGKEYS')]).toEqual(['556', 'D']);
  });

  it('that fails writes no new key onto the old song', async () => {
    const songValue = fakeRock.values.find((value) => value.EntityId === 2 && value.AttributeId === SONG_ID)!.Id;
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${songValue}`) throw new Error('Rock API error: 500');
      return originals.patch(url, body);
    };
    const result = await saveDraft(draft({ fields: [field(2, 'SONGKEYS', 'Bb-B', 'E'), song] }));
    expect(result).toMatchObject({ status: 'partial', items: [{ state: 'not-stored' }, { state: 'not-stored' }] });
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['555', 'Bb-B']);
  });

  it('that fails leaves the old key in the title, and an ordinary title edit is still saved', async () => {
    fakeRock.setValue(2, 'SONGKEYS', '');
    fakeRock.setValue(2, 'ACTIVITYTITLE', '<p>Paper Lantern (Bb)</p>');
    const songValue = fakeRock.values.find((value) => value.EntityId === 2 && value.AttributeId === SONG_ID)!.Id;
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${songValue}`) throw new Error('Rock API error: 500');
      return originals.patch(url, body);
    };
    const pick = draft({ fields: [song, field(2, 'ACTIVITYTITLE', '<p>Paper Lantern (Bb)</p>', '<p>Paper Lantern</p>')] });
    expect(await saveDraft(pick)).toMatchObject({ status: 'partial', items: [{ state: 'not-stored' }, { state: 'not-stored' }] });
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'ACTIVITYTITLE')]).toEqual(['555', '<p>Paper Lantern (Bb)</p>']);
    const renamed = draft({ fields: [song, field(2, 'ACTIVITYTITLE', '<p>Paper Lantern (Bb)</p>', '<p>Lanterns (Bb)</p>')] });
    expect(await saveDraft(renamed)).toMatchObject({ status: 'partial' });
    expect(fakeRock.value(2, 'ACTIVITYTITLE')).toBe('<p>Lanterns (Bb)</p>');
  });
});

describe('a new row of a draft', () => {
  const row = { clientId: 'n1', afterItemId: 1, title: 'Response', durationMinutes: 4, songItemId: SONG_A, attributeValues: { SONGKEYS: 'Bb-B' } };

  it('is made with its song and key', async () => {
    const result = await saveDraft(draft({ newRows: [row] }));
    const id = (result as { newIds: Record<string, number> }).newIds.n1;
    expect([fakeRock.value(id, 'SONGITEMID'), fakeRock.value(id, 'SONGKEYS')]).toEqual(['555', 'Bb-B']);
  });

  it('left with its key and no song is finished with both', async () => {
    let songRefused = false;
    fakeRock.post = async (url, body) => {
      if (url === '/AttributeValues' && body.AttributeId === SONG_ID && !songRefused) {
        songRefused = true;
        throw new Error('Rock API error: 500');
      }
      return originals.post(url, body);
    };
    // The key that landed cannot be taken back either, as when Rock stops answering.
    let keyHeld = false;
    fakeRock.patch = async (url, body) => {
      const value = fakeRock.values.find((one) => url === `/AttributeValues/${one.Id}`);
      if (value?.AttributeId === KEYS_ID && body.Value === '' && !keyHeld) {
        keyHeld = true;
        throw new Error('Rock API error: 500');
      }
      return originals.patch(url, body);
    };
    const result = await saveDraft(draft({ newRows: [row] }));
    expect(result).toMatchObject({ status: 'saved' });
    const id = (result as { newIds: Record<string, number> }).newIds.n1;
    expect([songRefused, keyHeld]).toEqual([true, true]);
    expect([fakeRock.value(id, 'SONGITEMID'), fakeRock.value(id, 'SONGKEYS')]).toEqual(['555', 'Bb-B']);
  });
});

it('putting a version back brings the song and its key back together', async () => {
  await saveField({ channelId: TEN, ...field(2, 'SONGKEYS', 'Bb-B', 'E') });
  await saveField({ channelId: TEN, ...field(2, 'SONGITEMID', '555', '556') });
  expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['556', '']);

  const log = await fetchChannelChangeLog(getV3StoreConfig()!, TEN, { limit: 100 });
  const { writes } = planRestore(log, 0, { ...(await plan()), loadedAt: '2026-12-31T00:00:00.000Z' });
  expect(await runWrites(writes, saveField)).toMatchObject({ saved: 2, changed: [], refused: [] });

  expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['555', 'Bb-B']);
  libraryUntouched();
});

it('a key and title change in one draft are one Save and one version, which the answer can undo', async () => {
  const fields = [field(2, 'ACTIVITYTITLE', '<p>Worship</p>', '<p>Worship set</p>'), field(2, 'SONGKEYS', 'Bb-B', 'E')];
  const result = await saveDraft(draft({ fields }));
  expect(result).toMatchObject({ status: 'saved', history: { recorded: true } });
  expect(recorded()).toEqual([[['SONGKEYS', 'Bb-B', 'E'], ['ACTIVITYTITLE', '<p>Worship</p>', '<p>Worship set</p>']]]);
  expect((result as { changes: unknown[] }).changes).toEqual([
    expect.objectContaining({ field: 'SONGKEYS', before: 'Bb-B' }),
    expect.objectContaining({ field: 'ACTIVITYTITLE', before: '<p>Worship</p>' }),
  ]);
  libraryUntouched();
});

describe('a Classic save', () => {
  const columns = [{ id: 7619, key: 'AUDIO', name: 'Audio' }, { id: KEYS_ID, key: 'SONGKEYS', name: 'Song keys' }];
  const whole = (patch: Partial<RunsheetItemRow> = {}): RunsheetItemRow => ({
    id: 2, title: 'Worship', order: 2, duration: 20, songItemId: SONG_A, attributeValues: { AUDIO: '<p>Loud</p>' }, ...patch,
  });

  it.each([
    ['a whole row without the key', whole(), undefined],
    ['a whole row with an empty key', whole({ attributeValues: { SONGKEYS: '' } }), undefined],
    ['a whole row with an old key', whole({ attributeValues: { SONGKEYS: 'A' } }), undefined],
    ['a whole row with a column list', whole({ attributeValues: { SONGKEYS: '' } }), columns],
    ['a single cell', whole({ changedKeys: ['AUDIO'] }), undefined],
    ['a single cell with a column list', whole({ changedKeys: ['AUDIO'] }), columns],
    ['the same song sent again', whole({ changedKeys: ['SONGITEMID'] }), columns],
  ])('by %s leaves the stored key alone', async (_label, row, list) => {
    expect(await rockBulkSaveRunsheetItems(TEN, [row], [], list)).toMatchObject({ success: true });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('Bb-B');
  });

  it.each([
    ['a whole row, which still carries the old key', whole({ songItemId: SONG_B, attributeValues: { SONGKEYS: 'Bb-B' } }), undefined],
    ['a whole row with a column list', whole({ songItemId: SONG_B, attributeValues: { SONGKEYS: 'A' } }), columns],
    ['a single cell', whole({ songItemId: SONG_B, changedKeys: ['songItemId'] }), undefined],
    ['removing the song', whole({ songItemId: null, changedKeys: ['SONGITEMID'] }), columns],
  ])('that changes the song by %s clears the key', async (_label, row, list) => {
    expect(await rockBulkSaveRunsheetItems(TEN, [row], [], list)).toMatchObject({ success: true });
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('');
    libraryUntouched();
  });

  it('that sends its own key with the new song keeps that key', async () => {
    const row = whole({ songItemId: SONG_B, attributeValues: { SONGKEYS: 'E' }, changedKeys: ['SONGITEMID', 'SONGKEYS'] });
    await rockBulkSaveRunsheetItems(TEN, [row], []);
    expect([fakeRock.value(2, 'SONGITEMID'), fakeRock.value(2, 'SONGKEYS')]).toEqual(['556', 'E']);
  });

  it('records the cleared key in the version with the song', async () => {
    await v3SaveRunsheetWithHistory({ channelId: TEN, items: [whole({ songItemId: SONG_B, changedKeys: ['songItemId'] })], deletedItemIds: [] });
    expect(recorded()[0]).toEqual(expect.arrayContaining([['SONGITEMID', '555', '556'], ['SONGKEYS', 'Bb-B', '']]));
  });
});

describe('the key goes with the song', () => {
  const held = (itemId: number) => [fakeRock.value(itemId, 'SONGITEMID'), fakeRock.value(itemId, 'SONGKEYS')];

  it('through Duplicate of an activity', async () => {
    const result = await duplicateActivity({ channelId: TEN, itemId: 2 });
    expect(held((result as { itemId: number }).itemId)).toEqual(['555', 'Bb-B']);
    libraryUntouched();
  });

  it('through Duplicate of a service', async () => {
    fakeRock.post = async (url, body) => {
      if (url !== '/ContentChannels') return originals.post(url, body);
      fakeRock.addChannel(500, body.Name);
      return 500;
    };
    const items = (await rockGetRunsheetDetails(TEN)).data!.items;
    await duplicateServiceRunsheetInternal('MNL Service // August 23, 2026 // 10AM', 13, undefined, items);
    expect(held(rowOf(500, 'Worship'))).toEqual(['555', 'Bb-B']);
    libraryUntouched();
  });

  it('through delete and restore', async () => {
    const deleted = await deleteActivity({ channelId: TEN, itemId: 2 });
    const snapshot = (deleted as { restore: any }).restore;
    const restored = await restoreActivity({ channelId: TEN, snapshot, requestKey: 'back-1' });
    expect(held((restored as { itemId: number }).itemId)).toEqual(['555', 'Bb-B']);
    libraryUntouched();
  });

  it('through a service created from a template', async () => {
    const redis = fakeRedis();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockImplementation(redis.command as typeof redisCommand);
    fakeRock.addChannel(700, 'MNL // Runsheet Master Template');
    fakeRock.addItem(700, 701, 1, { ACTIVITYTITLE: '<p>Opening</p>', SONGITEMID: '555', SONGKEYS: 'Bb-B' }, 'Opening');
    jest.mocked(rockCreateServiceRunsheet).mockImplementation(async (title) => {
      fakeRock.addChannel(600, title);
      return { success: true, id: 600 };
    });
    fakeRock.post = async (url, body) => (url === '/Schedules' ? 901 : originals.post(url, body));
    const result = await createService({
      campus: 'MNL', type: 'sunday', date: '2026-12-20', templateId: 700,
      newSchedule: { name: 'Noon', repeats: 'once', startTime: '12:00', endTime: '13:00' },
    });
    jest.mocked(isRedisEnabled).mockReturnValue(false);
    expect(result).toMatchObject({ ok: true, startApplied: true });
    expect(held(rowOf(600, 'Opening'))).toEqual(['555', 'Bb-B']);
  });

  it.each<['service' | 'template', Array<string | undefined>]>([
    ['service', ['0', undefined]],
    ['template', ['555', 'Bb-B']],
  ])('through a template copied from a %s as that source allows', async (source, expected) => {
    const { data } = await rockGetRunsheetDetails(TEN);
    fakeRock.addChannel(800, 'MNL // Copy // Runsheet Master Template');
    await rockBulkSaveRunsheetItems(800, buildTemplateCopyRows(data!.items, data!.columns, source), [], data!.columns);
    const rows = fakeRock.channelItems(800);
    expect(rows).toHaveLength(3);
    expect(held(rows[1].Id)).toEqual(expected);
  });

  const selection = (itemIds: number[]) => ({ sourceId: TEN, targetId: FOUR, itemIds, includePeople: false });
  const to = { preview: previewCopyRows, apply: applyCopyRows };
  const from = { preview: previewCopyFrom, apply: applyCopyFrom };

  async function copy(way: typeof to | typeof from, itemIds = [2], tick: string[] = []) {
    const preview = await way.preview(selection(itemIds));
    if (!preview.success) throw new Error(preview.error);
    return way.apply({ ...selection(itemIds), fingerprint: preview.preview.fingerprint, replaceFields: tick });
  }

  it.each([['copy rows', to], ['copy from another service', from]])('through %s, onto a row without the song', async (_label, way) => {
    expect(await copy(way)).toMatchObject({ failures: [] });
    expect(held(102)).toEqual(['555', 'Bb-B']);
    libraryUntouched();
  });

  it.each([['copy rows', to], ['copy from another service', from]])('through %s, as a new row', async (_label, way) => {
    fakeRock.items.delete(102);
    expect(await copy(way)).toMatchObject({ added: 1, failures: [] });
    expect(held(rowOf(FOUR, 'Worship'))).toEqual(['555', 'Bb-B']);
  });

  it.each(['Bb-B', 'A'])('in a copy that replaces another song holding %j, and Undo is told the key it had', async (there) => {
    fakeRock.setValue(102, 'SONGITEMID', '556');
    fakeRock.setValue(102, 'SONGKEYS', there);
    const result = await copy(from, [2], ['2:SONGITEMID']);
    expect(result).toMatchObject({ failures: [] });
    expect(held(102)).toEqual(['555', 'Bb-B']);
    expect((result as unknown as { updatedRows: Array<{ fields: unknown[] }> }).updatedRows[0].fields).toEqual(
      expect.arrayContaining([{ key: 'SONGKEYS', before: there, now: 'Bb-B' }]),
    );
  });

  it('but not when the song it belongs to is not replaced', async () => {
    fakeRock.setValue(102, 'SONGITEMID', '556');
    fakeRock.setValue(102, 'SONGKEYS', 'A');
    await copy(to);
    expect(held(102)).toEqual(['556', 'A']);
  });

  it('put back with the song when a later field of the copied row is refused', async () => {
    fakeRock.setValue(2, 'AUDIO', '<p>Loud</p>');
    fakeRock.setValue(102, 'SONGITEMID', '556');
    fakeRock.setValue(102, 'SONGKEYS', 'A');
    fakeRock.post = async (url, body) => {
      if (url === '/AttributeValues' && body.AttributeId === 7619) throw new Error('Rock API error: 500');
      return originals.post(url, body);
    };
    const result = await copy(to, [2], ['2:SONGITEMID']);
    expect(result.failures).toHaveLength(1);
    expect(held(102)).toEqual(['556', 'A']);
  });

  it('not put back when someone else has changed the copied song since', async () => {
    fakeRock.setValue(2, 'AUDIO', '<p>Loud</p>');
    fakeRock.setValue(102, 'SONGITEMID', '556');
    fakeRock.setValue(102, 'SONGKEYS', 'A');
    fakeRock.post = async (url, body) => {
      if (url === '/AttributeValues' && body.AttributeId === 7619) {
        fakeRock.setValue(102, 'SONGITEMID', '557');
        throw new Error('Rock API error: 500');
      }
      return originals.post(url, body);
    };
    await copy(to, [2], ['2:SONGITEMID']);
    expect(held(102)).toEqual(['557', '']);
  });

  const SONG_CHANGE: ApplyChange = { id: 'song', kind: 'field', itemId: 2, field: 'SONGITEMID', before: '', after: '555' };
  const KEY_CHANGE: ApplyChange = { id: 'keys', kind: 'field', itemId: 2, field: 'SONGKEYS', before: '', after: 'Bb-B' };

  async function apply(changes: ApplyChange[]) {
    const read = await readApplyTarget({ sourceChannelId: TEN, targetChannelId: FOUR, changes });
    if (!read.success) throw new Error(read.error);
    const selected = read.fits.flatMap((fit) => ('seen' in fit ? [{ id: fit.id, targetItemId: fit.targetItemId, seen: fit.seen }] : []));
    return applyToTarget({ sourceChannelId: TEN, targetChannelId: FOUR, changes, selected });
  }

  it.each([
    ['the song alone', [SONG_CHANGE]],
    ['the song and its key', [KEY_CHANGE, SONG_CHANGE]],
  ])("through apply to the day's other services, given %s", async (_label, changes) => {
    expect(await apply(changes)).toMatchObject({ success: true, outcomes: changes.map(() => expect.objectContaining({ status: 'saved' })) });
    expect(held(102)).toEqual(['555', 'Bb-B']);
    libraryUntouched();
  });

  it('through apply over a row that held another song with that key already', async () => {
    fakeRock.setValue(102, 'SONGITEMID', '556');
    fakeRock.setValue(102, 'SONGKEYS', 'Bb-B');
    await apply([{ ...SONG_CHANGE, before: '556' }, { ...KEY_CHANGE, before: 'A' }]);
    expect(held(102)).toEqual(['555', 'Bb-B']);
  });

  it('through apply when Rock stores the song and then answers with an error', async () => {
    fakeRock.post = async (url, body) => {
      const answer = await originals.post(url, body);
      if (url === '/AttributeValues' && body.AttributeId === SONG_ID) {
        // The save's own read-back gets no answer either, so apply has to look for itself.
        let lost = false;
        fakeRock.get = async (read, params) => {
          if (!lost && isItemRead(read, params, 102)) {
            lost = true;
            throw new Error('Rock API error: 500');
          }
          return originals.get(read, params);
        };
        throw new Error('Rock API error: 500');
      }
      return answer;
    };
    expect(await apply([SONG_CHANGE])).toMatchObject({ outcomes: [{ status: 'saved' }] });
    expect(held(102)).toEqual(['555', 'Bb-B']);
  });

  it('keeps the target key when apply could not change its song', async () => {
    fakeRock.setValue(102, 'SONGITEMID', '555');
    fakeRock.setValue(102, 'SONGKEYS', 'Bb-B');
    fakeRock.setValue(2, 'SONGITEMID', '556');
    fakeRock.setValue(2, 'SONGKEYS', '');
    const songValue = fakeRock.values.find((one) => one.EntityId === 102 && one.AttributeId === SONG_ID)!.Id;
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${songValue}`) throw new Error('Rock API error: 500');
      return originals.patch(url, body);
    };
    const result = await apply([{ ...SONG_CHANGE, before: '555', after: '556' }, { ...KEY_CHANGE, before: 'Bb-B', after: '' }]);
    expect(result).toMatchObject({ outcomes: [{ status: 'left' }, { status: 'left' }] });
    expect(held(102)).toEqual(['555', 'Bb-B']);
  });

  it('never through apply onto another song', async () => {
    fakeRock.setValue(102, 'SONGITEMID', '556');
    const changes = [KEY_CHANGE];
    expect(await apply(changes)).toMatchObject({ outcomes: [{ status: 'left', reason: expect.stringContaining('another song') }] });
    expect(held(102)).toEqual(['556', undefined]);
  });

  it('set, cleared, copied and applied, never touches the library song or its channel', async () => {
    const set = async (base: string, value: string) =>
      expect(await saveField({ channelId: TEN, ...field(2, 'SONGKEYS', base, value) })).toMatchObject({ status: 'saved' });
    await set('Bb-B', 'E');
    await set('E', '');
    await set('', 'Bb-B');
    await copy(to);
    expect(held(102)).toEqual(['555', 'Bb-B']);
    fakeRock.setValue(102, 'SONGKEYS', '');
    await apply([KEY_CHANGE]);
    expect(held(102)).toEqual(['555', 'Bb-B']);
    libraryUntouched();
  });
});
