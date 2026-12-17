import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import {
  configureStore,
  editorSession,
  fakeRock,
  MNL_CHANNEL,
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from './__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('./__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seedRunsheets();
  unconfigureStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

import { addActivity, deleteActivity, duplicateActivity, moveActivity, restoreActivity } from './activities';
import { appendCopiedActivity, gateEdit } from './operations';
import { applyCopyRows, previewCopyRows } from '@/v3/actions/server/copyRows';

const titles = () => fakeRock.channelItems(MNL_CHANNEL).map((item) => item.Title);

describe('activity actions authorization', () => {
  it.each([
    ['addActivity', () => addActivity({ channelId: MNL_CHANNEL, title: '<p>New</p>' })],
    ['moveActivity', () => moveActivity({ channelId: MNL_CHANNEL, itemId: 2, direction: 'up' })],
    ['duplicateActivity', () => duplicateActivity({ channelId: MNL_CHANNEL, itemId: 2 })],
    ['deleteActivity', () => deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 })],
    [
      'restoreActivity',
      () =>
        restoreActivity({
          channelId: MNL_CHANNEL,
          snapshot: { title: '<p>X</p>', durationMinutes: 1, songItemId: null, attributeValues: {}, afterItemId: null, position: 0 },
        }),
    ],
  ])('%s gives a viewer an authorization error and writes nothing', async (_name, run) => {
    mockSession.mockResolvedValue(viewerSession());
    const result = await run();
    expect(result).toMatchObject({ status: 'failed', reason: 'unauthorized' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([
    ['moveActivity', () => moveActivity({ channelId: MNL_CHANNEL, itemId: 50, direction: 'up' })],
    ['duplicateActivity', () => duplicateActivity({ channelId: MNL_CHANNEL, itemId: 50 })],
    ['deleteActivity', () => deleteActivity({ channelId: MNL_CHANNEL, itemId: 50 })],
  ])('%s refuses an item from another runsheet', async (_name, run) => {
    const result = await run();
    expect(result).toEqual({ status: 'failed', reason: 'invalid', error: 'One or more runsheet items are not part of this runsheet.' });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.items.has(50)).toBe(true);
  });
});

describe('activity actions', () => {
  it('adds an activity after another, moving later rows down', async () => {
    const result = await addActivity({ channelId: MNL_CHANNEL, afterItemId: 1, title: '<p>Prayer</p>', durationMinutes: 3 });

    expect(result).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Welcome', 'Prayer', 'Worship', 'Sermon']);
    const newId = (result as { itemId: number }).itemId;
    expect(fakeRock.value(newId, 'ACTIVITYTITLE')).toBe('<p>Prayer</p>');
    expect(fakeRock.value(newId, 'DURATION')).toBe('3');
  });

  it('removes the new row again when moving later rows fails, so a retry cannot duplicate it', async () => {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      if (url === '/ContentChannelItems/3') throw new Error('Rock API error: 500');
      return originalPatch(url, body);
    };
    try {
      const result = await addActivity({ channelId: MNL_CHANNEL, afterItemId: 1, title: '<p>Prayer</p>' });
      expect(result).toMatchObject({ status: 'failed', reason: 'rock-error' });
      expect(titles()).not.toContain('Prayer');
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('rolls back only the copied row if creating an attribute fails, without changing existing rows or channel metadata', async () => {
    const originalPost = fakeRock.post;
    fakeRock.channels.get(MNL_CHANNEL)!.ItemsManuallyOrdered = false;
    const before = fakeRock.channelItems(MNL_CHANNEL).map((item) => ({ ...item }));
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error(gate.failure.error);
    fakeRock.post = async (url, body) => {
      if (url === '/AttributeValues' && body.AttributeId === 10266) throw new Error('Rock API error: 500');
      return originalPost(url, body);
    };
    try {
      const result = await appendCopiedActivity(gate.ctx, [
        { key: 'ACTIVITYTITLE', kind: 'title', raw: 'Copied notes' },
        { key: 'DURATION', kind: 'duration', raw: '3' },
        { key: 'DESCRIPTION', kind: 'richText', raw: 'New detail' },
      ], { title: 'copied notes', viaLineage: false }, async () => undefined);
      expect(result).toMatchObject({ status: 'failed', reason: 'rock-error' });
      expect(fakeRock.channelItems(MNL_CHANNEL)).toEqual(before);
      expect(fakeRock.writes.filter(({ method }) => method === 'DELETE')).toHaveLength(1);
      expect(fakeRock.writes.some(({ url }) => url.startsWith('/ContentChannels/'))).toBe(false);
    } finally {
      fakeRock.post = originalPost;
    }
  });

  it('copies rows into an existing Rock service in place, including a renamed lineage match', async () => {
    const sourceChannel = fakeRock.channels.get(MNL_CHANNEL)!;
    const targetChannel = 88;
    const targetName = sourceChannel.Name.replace(/\/\/[^/]+$/, '// 11AM');
    fakeRock.addChannel(targetChannel, targetName);
    fakeRock.channels.get(targetChannel)!.ItemsManuallyOrdered = false;
    fakeRock.addItem(targetChannel, 501, 1, { ACTIVITYTITLE: 'Message', DURATION: '25', PLATFORM: 'Keep this person', SIBLINGKEY: 'shared-message' });
    fakeRock.addItem(targetChannel, 502, 1, { ACTIVITYTITLE: 'Target-only', DURATION: '6' });
    fakeRock.setValue(3, 'SIBLINGKEY', 'shared-message');
    const selection = { sourceId: MNL_CHANNEL, targetId: targetChannel, itemIds: [1, 3], includePeople: false };
    const preview = await previewCopyRows(selection);
    if (!preview.success) throw new Error(preview.error);
    expect(preview.preview.rows.map(({ title, targetId }) => [title, targetId])).toEqual([['Welcome', undefined], ['Sermon', 501]]);
    expect(JSON.stringify(preview)).not.toContain('shared-message');
    expect(fakeRock.dataWrites()).toEqual([]);

    const result = await applyCopyRows({ ...selection, fingerprint: preview.preview.fingerprint, replaceFields: ['3:DURATION'] });
    expect(result).toMatchObject({ added: 1, updated: 1, failures: [] });
    expect(fakeRock.channelItems(targetChannel).map(({ Title, Order }) => [Title, Order])).toEqual([
      ['Message', 1], ['Target-only', 1], ['Welcome', 2],
    ]);
    expect(fakeRock.value(501, 'PLATFORM')).toBe('Keep this person');
    expect(fakeRock.value(501, 'SIBLINGKEY')).toBe('shared-message');
    expect(fakeRock.writes.some(({ url }) => url.startsWith('/ContentChannels/'))).toBe(false);
  });

  it('leaves no new row behind when a row it had to move was deleted meanwhile', async () => {
    const originalGet = fakeRock.get;
    let deleted = false;
    fakeRock.get = async (url, params) => {
      const result = await originalGet(url, params);
      // Another editor deletes Sermon right after this add read the runsheet.
      if (!deleted && url === '/ContentChannelItems' && params?.loadAttributes === 'simple' && String(params?.$filter).startsWith('ContentChannelId eq')) {
        deleted = true;
        await fakeRock.del('/ContentChannelItems/3');
        fakeRock.writes = [];
      }
      return result;
    };
    try {
      const result = await addActivity({ channelId: MNL_CHANNEL, afterItemId: 1, title: '<p>Prayer</p>' });
      expect(result).toMatchObject({ status: 'failed', reason: 'not-found' });
      expect(titles()).toEqual(['Welcome', 'Worship']);
    } finally {
      fakeRock.get = originalGet;
    }
  });

  it('adds at the end by default and at the top for a null anchor', async () => {
    await addActivity({ channelId: MNL_CHANNEL, title: '<p>Last</p>' });
    await addActivity({ channelId: MNL_CHANNEL, afterItemId: null, title: '<p>First</p>' });
    expect(titles()).toEqual(['First', 'Welcome', 'Worship', 'Sermon', 'Last']);
  });

  it('rejects an unsanitised title without writing', async () => {
    const result = await addActivity({ channelId: MNL_CHANNEL, title: '<p>x</p><script>1</script>' });
    expect(result).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('moves an activity up and down, and is a no-op at the edge', async () => {
    await moveActivity({ channelId: MNL_CHANNEL, itemId: 3, direction: 'up' });
    expect(titles()).toEqual(['Welcome', 'Sermon', 'Worship']);
    await moveActivity({ channelId: MNL_CHANNEL, itemId: 3, direction: 'down' });
    expect(titles()).toEqual(['Welcome', 'Worship', 'Sermon']);

    fakeRock.writes = [];
    const edge = await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'up' });
    expect(edge).toMatchObject({ status: 'saved', history: { recorded: false, reason: 'unchanged' } });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('moves past the hidden Roster rows', async () => {
    fakeRock.addItem(MNL_CHANNEL, 9, 2, { ACTIVITYTITLE: 'Roster: Service Director', DURATION: '0' }, 'Roster: Service Director');
    fakeRock.items.get(2)!.Order = 3;
    fakeRock.items.get(3)!.Order = 4;
    await moveActivity({ channelId: MNL_CHANNEL, itemId: 2, direction: 'up' });
    expect(titles()).toEqual(['Worship', 'Roster: Service Director', 'Welcome', 'Sermon']);
  });

  it('duplicates an activity below itself with its values but not its sibling key', async () => {
    const result = await duplicateActivity({ channelId: MNL_CHANNEL, itemId: 1 });

    expect(result).toMatchObject({ status: 'saved' });
    const copyId = (result as { itemId: number }).itemId;
    expect(titles()).toEqual(['Welcome', 'Welcome', 'Worship', 'Sermon']);
    expect(fakeRock.value(copyId, 'AUDIO')).toBe('<p>Mics on</p>');
    expect(fakeRock.value(copyId, 'DURATION')).toBe('5');
    expect(fakeRock.value(copyId, 'SIBLINGKEY')).toBeUndefined();
  });

  it('deletes an activity and restores it in place for Undo', async () => {
    const deleted = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 });

    expect(deleted).toMatchObject({
      status: 'saved',
      itemId: 2,
      restore: {
        title: '<p>Worship</p>',
        durationMinutes: 20,
        songItemId: 555,
        afterItemId: 1,
        position: 1,
        attributeValues: expect.objectContaining({ PLATFORM: 'Jo Leader' }),
      },
    });
    expect(titles()).toEqual(['Welcome', 'Sermon']);

    const restored = await restoreActivity({ channelId: MNL_CHANNEL, snapshot: (deleted as any).restore });
    expect(restored).toMatchObject({ status: 'saved' });
    const newId = (restored as { itemId: number }).itemId;
    expect(titles()).toEqual(['Welcome', 'Worship', 'Sermon']);
    expect(fakeRock.value(newId, 'PLATFORM')).toBe('Jo Leader');
    expect(fakeRock.value(newId, 'SONGITEMID')).toBe('555');
  });

  it('restores at the old position when the preceding row is gone', async () => {
    const result = await restoreActivity({
      channelId: MNL_CHANNEL,
      snapshot: { title: '<p>Back</p>', durationMinutes: 2, songItemId: null, attributeValues: {}, afterItemId: 12345, position: 2 },
    });
    expect(result).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Welcome', 'Worship', 'Back', 'Sermon']);
  });

  it('rejects a restore snapshot carrying unsanitised markup', async () => {
    const result = await restoreActivity({
      channelId: MNL_CHANNEL,
      snapshot: { title: '<p>Back</p>', durationMinutes: 2, songItemId: null, attributeValues: { AUDIO: '<iframe src=x>' }, afterItemId: null, position: 0 },
    });
    expect(result).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('records each structural change and survives a store failure', async () => {
    const store = configureStore();
    await addActivity({ channelId: MNL_CHANNEL, title: '<p>Prayer</p>' });
    expect(store.appended[0].p_entries[0]).toMatchObject({ field_key: 'activity', summary: 'Added activity "Prayer"' });

    configureStore({ failAppend: true });
    const result = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 3 });
    expect(result).toMatchObject({ status: 'saved', history: { recorded: false, reason: 'error' } });
    expect(fakeRock.items.has(3)).toBe(false);
  });
});
