import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { configureStore, editorSession, fakeRock, unconfigureStore } from '@/server-actions/v3/plan/__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { fetchChannelChangeLog } from '@/server-actions/v3/internal/storeRepository';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { planRestore } from '@/v3/history/model';
import { applyCopyRows, previewCopyRows } from '../server/copyRows';

const NINE = 901;
const ELEVEN = 902;
/** A service whose Rock attributes have no SONGITEMID. */
const FOUR = 903;
const SONG_ATTRIBUTE = 7002;
const AUDIO_ATTRIBUTE = 7619;
const NO_SONG_NOTE = "Song isn't available in this service.";

const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const rock = { get: fakeRock.get, post: fakeRock.post, patch: fakeRock.patch };

/**
 * 9AM holds three rows with made-up songs. 11AM has no "Slow songs" (a new row), "Worship set" with
 * another song (a replacement) and "Response" with none (an update). The targets are seeded first, so
 * their Rock value ids are the same with and without songs on the source.
 */
function seed({ sourceSongs = true, responseSong }: { sourceSongs?: boolean; responseSong?: string } = {}) {
  fakeRock.reset();
  fakeRock.addChannel(NINE, 'MNL Sunday Service // December 13, 2026 // 9AM');
  fakeRock.addChannel(ELEVEN, 'MNL Sunday Service // December 13, 2026 // 11AM');
  fakeRock.addChannel(FOUR, 'MNL Sunday Service // December 13, 2026 // 4PM');
  for (const [channel, base] of [[ELEVEN, 20], [FOUR, 30]] as const) {
    fakeRock.addItem(channel, base + 2, 1, { ACTIVITYTITLE: '<p>Worship set</p>', DURATION: '20', AUDIO: '', ...(channel === ELEVEN ? { SONGITEMID: '999' } : {}) }, 'Worship set');
    fakeRock.addItem(channel, base + 3, 2, { ACTIVITYTITLE: '<p>Response</p>', DURATION: '5', AUDIO: '', ...(channel === ELEVEN && responseSong !== undefined ? { SONGITEMID: responseSong } : {}) }, 'Response');
  }
  const song = (id: string): Record<string, string> => (sourceSongs ? { SONGITEMID: id } : {});
  fakeRock.addItem(NINE, 11, 1, { ACTIVITYTITLE: '<p>Slow songs</p>', DURATION: '10', ...song('601') }, 'Slow songs');
  fakeRock.addItem(NINE, 12, 2, { ACTIVITYTITLE: '<p>Worship set</p>', DURATION: '20', AUDIO: '<p>New mix</p>', ...song('602') }, 'Worship set');
  fakeRock.addItem(NINE, 13, 3, { ACTIVITYTITLE: '<p>Response</p>', DURATION: '5', ...song('603') }, 'Response');
  fakeRock.nextId = 2000;
}

beforeEach(() => {
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
  fakeRock.get = async (url, params) => {
    const found = await rock.get(url, params);
    return url === '/Attributes' && String(params?.$filter).includes(`EntityTypeQualifierValue eq '${FOUR}'`)
      ? (found as Array<{ Key: string }>).filter((attribute) => attribute.Key !== 'SONGITEMID')
      : found;
  };
  unconfigureStore();
  seed();
});

afterEach(() => {
  Object.assign(fakeRock, rock);
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

const selection = (targetId: number) => ({ sourceId: NINE, targetId, itemIds: [11, 12, 13], includePeople: false });

async function preview(targetId: number) {
  const result = await previewCopyRows(selection(targetId));
  if (!result.success) throw new Error(result.error);
  return result.preview;
}

/** Previews and applies; `replace` ticks every replacement the preview offers. */
async function copy(targetId: number, { replace = false } = {}) {
  const { fingerprint, rows } = await preview(targetId);
  const replaceFields = replace ? rows.flatMap((row) => row.updates.filter((cell) => cell.conflict).map((cell) => cell.id)) : [];
  fakeRock.writes = [];
  return applyCopyRows({ ...selection(targetId), fingerprint, replaceFields });
}

const added = () => fakeRock.channelItems(ELEVEN).find((item) => item.Title === 'Slow songs')!;
const songValueId = (itemId: number) => fakeRock.values.find((value) => value.EntityId === itemId && value.AttributeId === SONG_ATTRIBUTE)?.Id;
/** Whether a Rock write is one to the song link, given the value ids the destination rows held before. */
const songWrite = (existing: Array<number | undefined>) => (write: { url: string; body?: any }) =>
  write.body?.AttributeId === SONG_ATTRIBUTE || existing.some((id) => id !== undefined && write.url === `/AttributeValues/${id}`);

describe('a destination with the song field', () => {
  it('offers the song for a new row, a row with no song and a row with another song', async () => {
    const [slow, worship, response] = (await preview(ELEVEN)).rows;

    expect(slow.kind).toBe('add');
    expect(slow.addFields).toContainEqual(expect.objectContaining({ key: 'SONGITEMID', raw: '601' }));
    expect(worship.updates).toContainEqual(expect.objectContaining({ id: '12:SONGITEMID', conflict: true, base: expect.objectContaining({ raw: '999' }) }));
    expect(response.kind).toBe('update');
    expect(response.updates).toEqual([expect.objectContaining({ id: '13:SONGITEMID', conflict: false, field: expect.objectContaining({ raw: '603' }) })]);
    expect([slow, worship, response].flatMap((row) => row.notes)).toEqual([]);
  });

  it('writes the new and missing songs, and replaces another song only when ticked', async () => {
    expect(await copy(ELEVEN)).toEqual({ added: 1, updated: 2, failures: [] });
    expect(fakeRock.value(added().Id, 'SONGITEMID')).toBe('601');
    expect(fakeRock.value(23, 'SONGITEMID')).toBe('603');
    expect(fakeRock.value(22, 'SONGITEMID')).toBe('999');

    seed();
    expect(await copy(ELEVEN, { replace: true })).toEqual({ added: 1, updated: 2, failures: [] });
    expect(fakeRock.value(22, 'SONGITEMID')).toBe('602');
  });

  it('adds only the song link to the writes it makes without a song, and never clears a song', async () => {
    seed({ sourceSongs: false });
    expect(await copy(ELEVEN, { replace: true })).toEqual({ added: 1, updated: 1, failures: [] });
    const without = fakeRock.dataWrites();
    expect(without.length).toBeGreaterThan(0);
    expect(without.filter(songWrite([songValueId(22)]))).toEqual([]);
    expect(fakeRock.value(added().Id, 'SONGITEMID')).toBeUndefined();
    expect(fakeRock.value(22, 'SONGITEMID')).toBe('999');
    expect(fakeRock.value(23, 'SONGITEMID')).toBeUndefined();

    seed();
    const replaced = songValueId(22);
    await copy(ELEVEN, { replace: true });
    const song = songWrite([replaced]);
    expect(fakeRock.dataWrites().filter((write) => !song(write))).toEqual(without);
    expect(fakeRock.dataWrites().filter(song)).toEqual([
      { method: 'POST', url: '/AttributeValues', body: { AttributeId: SONG_ATTRIBUTE, EntityId: added().Id, Value: '601' } },
      { method: 'PATCH', url: `/AttributeValues/${replaced}`, body: { Value: '602' } },
      { method: 'POST', url: '/AttributeValues', body: { AttributeId: SONG_ATTRIBUTE, EntityId: 23, Value: '603' } },
    ]);
  });

  // The classic editor and service templates store "0" for a music row with no song picked yet.
  it('copies the song to a row marked as music with no song picked', async () => {
    seed({ responseSong: '0' });

    expect(await copy(ELEVEN)).toEqual({ added: 1, updated: 2, failures: [] });
    expect(fakeRock.value(23, 'SONGITEMID')).toBe('603');
  });
});

describe('a destination without the song field', () => {
  it('says the song is not available and writes no song', async () => {
    const rows = (await preview(FOUR)).rows;

    expect(rows.map((row) => row.notes)).toEqual([[NO_SONG_NOTE], [NO_SONG_NOTE], [NO_SONG_NOTE]]);
    expect(rows.flatMap((row) => [...row.addFields, ...row.updates.map((cell) => cell.field)]).map((field) => field.key)).not.toContain('SONGITEMID');

    expect(await copy(FOUR, { replace: true })).toEqual({ added: 1, updated: 1, failures: [] });
    expect(fakeRock.dataWrites().length).toBeGreaterThan(0);
    expect(fakeRock.values.filter((value) => value.AttributeId === SONG_ATTRIBUTE && value.EntityId !== 11 && value.EntityId !== 12 && value.EntityId !== 13 && value.EntityId !== 22)).toEqual([]);
    expect(fakeRock.dataWrites().filter(songWrite([]))).toEqual([]);
  });

  it('says nothing about songs for rows that have none', async () => {
    seed({ sourceSongs: false });

    expect((await preview(FOUR)).rows.flatMap((row) => row.notes)).toEqual([]);
  });
});

describe('a row that fails part way', () => {
  /** Rock refuses the Audio write on one destination row, after that row's song was written. */
  function refuseAudio(itemId: number) {
    fakeRock.post = async (url, body: any) => {
      if (body?.AttributeId === AUDIO_ATTRIBUTE && body.EntityId === itemId) throw new Error('Rock API error: 500');
      return rock.post(url, body);
    };
    const audioId = fakeRock.values.find((value) => value.EntityId === itemId && value.AttributeId === AUDIO_ATTRIBUTE)?.Id;
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${audioId}`) throw new Error('Rock API error: 500');
      return rock.patch(url, body);
    };
  }

  it("puts the destination's earlier song back", async () => {
    refuseAudio(22);
    const replaced = songValueId(22);

    const result = await copy(ELEVEN, { replace: true });

    expect(result.failures).toEqual([expect.stringMatching(/^Worship set · Audio: .*This row was put back to how it was\.$/)]);
    expect(fakeRock.writes.filter(songWrite([replaced])).map((write: any) => write.body.Value)).toEqual(['601', '602', '999']);
    expect(fakeRock.value(22, 'SONGITEMID')).toBe('999');
  });

  // undefined: no value row yet, so the copy creates one and the rollback has to blank it.
  it.each([undefined, '', '0'])('puts back a row that held no song (%j)', async (before) => {
    seed({ responseSong: before });
    fakeRock.addItem(NINE, 13, 3, { ACTIVITYTITLE: '<p>Response</p>', DURATION: '5', SONGITEMID: '603', AUDIO: '<p>Fade out</p>' }, 'Response');
    refuseAudio(23);

    const result = await copy(ELEVEN);

    expect(result.failures).toEqual([expect.stringMatching(/^Response · Audio: .*This row was put back to how it was\.$/)]);
    expect(fakeRock.writes.some((write: any) => write.body?.Value === '603')).toBe(true);
    expect(fakeRock.value(23, 'SONGITEMID')).toBe(before ?? '');
  });

  it('puts a music row with no song picked back to "0" on a Version history restore, and it can be copied to again', async () => {
    configureStore();
    seed({ responseSong: '0' });
    await copy(ELEVEN);
    expect(fakeRock.value(23, 'SONGITEMID')).toBe('603');

    const entries = await fetchChannelChangeLog(getV3StoreConfig()!, ELEVEN, { limit: 100 });
    expect(entries).toContainEqual(expect.objectContaining({ itemId: 23, fieldKey: 'SONGITEMID', beforeValue: '0', afterValue: '603' }));

    const loaded = await getServicePlan(ELEVEN);
    if (!loaded.success) throw new Error(loaded.error);
    const restore = planRestore(entries, 0, loaded.plan).writes.filter((write) => write.itemId === 23 && write.field === 'SONGITEMID');
    expect(restore).toEqual([expect.objectContaining({ baseValue: '603', value: '0', restoring: true })]);
    expect(await saveField(restore[0])).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(23, 'SONGITEMID')).toBe('0');

    expect((await copy(ELEVEN)).failures).toEqual([]);
    expect(fakeRock.value(23, 'SONGITEMID')).toBe('603');
  });

  it('records the earlier song id, and Version history restore brings it back', async () => {
    configureStore();
    await copy(ELEVEN, { replace: true });
    expect(fakeRock.value(22, 'SONGITEMID')).toBe('602');

    const entries = await fetchChannelChangeLog(getV3StoreConfig()!, ELEVEN, { limit: 100 });
    expect(entries).toContainEqual(expect.objectContaining({ itemId: 22, fieldKey: 'SONGITEMID', beforeValue: '999', afterValue: '602' }));

    const loaded = await getServicePlan(ELEVEN);
    if (!loaded.success) throw new Error(loaded.error);
    const restore = planRestore(entries, 0, loaded.plan).writes.filter((write) => write.itemId === 22 && write.field === 'SONGITEMID');
    expect(restore).toEqual([expect.objectContaining({ baseValue: '602', value: '999' })]);
    expect(await saveField(restore[0])).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(22, 'SONGITEMID')).toBe('999');
  });
});
