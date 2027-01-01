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
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from './__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('./__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
const mockLock = { waitMs: 200 };
jest.mock('@/server-actions/internal/writeLock', () => {
  const actual = jest.requireActual<any>('@/server-actions/internal/writeLock');
  // A call these tests stop halfway keeps its lock, so a create waits a moment here and not the full five seconds.
  return {
    ...actual,
    withWriteLock: (keys: any, work: any, waitMs?: number) => actual.withWriteLock(keys, work, waitMs && Math.min(waitMs, mockLock.waitMs)),
  };
});

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seedRunsheets();
  unconfigureStore();
  mockLock.waitMs = 200;
  mockSession.mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

import { addActivity, deleteActivity, duplicateActivity, moveActivity, restoreActivity } from './activities';
import { appendCopiedActivity, gateEdit } from './operations';
import { MAX_MOVE_PASSING } from './schemas';
import { planCacheTag } from '@/server-actions/v3/internal/planCache';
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

  describe('a copy that fails part way through a row', () => {
    const TARGET = 88;
    const GUID = '3f2b6c1e-8d4a-4b7e-9c55-0a1b2c3d4e5f';
    const valueId = (itemId: number, key: string) => fakeRock.values.find((v) => v.EntityId === itemId && v.AttributeId === ATTRIBUTES.find((a) => a.Key === key)!.Id)!.Id;

    function seedTarget(values: Record<string, string>, persisted?: string) {
      const name = fakeRock.channels.get(MNL_CHANNEL)!.Name.replace(/\/\/[^/]+$/, '// 11AM');
      fakeRock.addChannel(TARGET, name);
      fakeRock.channels.get(TARGET)!.ItemsManuallyOrdered = false;
      fakeRock.addItem(TARGET, 501, 1, { ACTIVITYTITLE: 'Sermon', ...values }, 'Sermon');
      if (persisted) fakeRock.setValue(501, 'PLATFORM', values.PLATFORM, persisted);
    }

    async function copy(replaceFields: string[], includePeople = false, itemIds = [3]) {
      const selection = { sourceId: MNL_CHANNEL, targetId: TARGET, itemIds, includePeople };
      const preview = await previewCopyRows(selection);
      if (!preview.success) throw new Error(preview.error);
      fakeRock.writes = [];
      return applyCopyRows({ ...selection, fingerprint: preview.preview.fingerprint, replaceFields });
    }

    /** Runs `during` just before the matching Rock write, to stand in for another editor or a Rock outage. */
    function interceptWrite(match: (method: string, url: string, body: any) => boolean, during: () => void | Promise<void>, afterwards = false) {
      const { patch, post } = fakeRock;
      const run = async <T,>(hit: boolean, write: () => Promise<T>) => {
        if (hit && !afterwards) await during();
        const done = await write();
        if (hit && afterwards) await during();
        return done;
      };
      fakeRock.patch = (url, body) => run(match('PATCH', url, body), () => patch(url, body));
      fakeRock.post = (url, body) => run(match('POST', url, body), () => post(url, body));
      return () => { fakeRock.patch = patch; fakeRock.post = post; };
    }
    /** A write of one attribute value of the destination row: a new value (POST) or an existing one (PATCH). */
    const attribute = (key: string) => (_method: string, url: string, body: any) => {
      const attributeId = ATTRIBUTES.find((a) => a.Key === key)!.Id;
      if (url === '/AttributeValues') return body.AttributeId === attributeId && body.EntityId === 501;
      return /^\/AttributeValues\/\d+$/.test(url) && Number(url.split('/')[2]) === fakeRock.values.find((v) => v.AttributeId === attributeId && v.EntityId === 501)?.Id;
    };
    const rockDown = () => { throw new Error('Rock API error: 500'); };

    it('puts the saved field back when a later field ends in a conflict, and attempts nothing after it', async () => {
      seedTarget({ DURATION: '25' });
      fakeRock.setValue(3, 'AUDIO', '<p>Source audio</p>');
      // Another editor fills Detail right after Duration is saved, before the copy reaches it.
      const restore = interceptWrite(attribute('DURATION'), () => { fakeRock.setValue(501, 'DESCRIPTION', '<p>Typed by someone else</p>'); }, true);
      try {
        const result = await copy(['3:DURATION']);
        expect(result.updated).toBe(0);
        expect(result.failures).toEqual(['Sermon · Detail: Changed during copy; left untouched. This row was put back to how it was.']);
        expect(result.error).toBeUndefined();
      } finally {
        restore();
      }
      expect(fakeRock.value(501, 'DURATION')).toBe('25');
      expect(fakeRock.value(501, 'DESCRIPTION')).toBe('<p>Typed by someone else</p>');
      expect(fakeRock.value(501, 'AUDIO')).toBeUndefined();
    });

    it('puts the saved fields back, then stops, when a later field fails in Rock', async () => {
      seedTarget({ DURATION: '25', AUDIO: '<p>Old audio</p>' });
      fakeRock.setValue(3, 'AUDIO', '<p>Source audio</p>');
      const restore = interceptWrite(attribute('DESCRIPTION'), rockDown);
      try {
        const result = await copy(['3:DURATION', '3:AUDIO']);
        expect(result.error).toMatch(/Could not finish this copy/);
        expect(result.updated).toBe(0);
        expect(result.failures).toHaveLength(1);
        expect(result.failures[0]).toMatch(/^Sermon · Detail: .* This row was put back to how it was\.$/);
      } finally {
        restore();
      }
      expect(fakeRock.value(501, 'DURATION')).toBe('25');
      expect(fakeRock.value(501, 'AUDIO')).toBe('<p>Old audio</p>');
      expect(fakeRock.value(501, 'DESCRIPTION')).toBeUndefined();
    });

    it('restores a people cell to its stored alias GUID, not to the name it displays', async () => {
      seedTarget({ DURATION: '25', PLATFORM: GUID }, 'Keep This Person');
      fakeRock.setValue(3, 'PLATFORM', 'Jo Leader');
      const restore = interceptWrite(attribute('DESCRIPTION'), rockDown);
      try {
        const result = await copy(['3:DURATION', '3:PLATFORM'], true);
        expect(result.failures[0]).toMatch(/This row was put back to how it was\.$/);
      } finally {
        restore();
      }
      expect(fakeRock.value(501, 'PLATFORM')).toBe(GUID);
      expect(fakeRock.value(501, 'DURATION')).toBe('25');
      const personWrites = fakeRock.writes.filter(({ url }) => url === `/AttributeValues/${valueId(501, 'PLATFORM')}`);
      expect(personWrites.map(({ body }) => (body as any).Value)).toEqual(['Jo Leader', GUID]);
    });

    it('restores the prior alias GUID when Rock stores the copied person as a different alias GUID', async () => {
      const copiedGuid = '9a8b7c6d-1111-4222-8333-444455556666';
      seedTarget({ DURATION: '25', PLATFORM: GUID }, 'Keep This Person');
      fakeRock.setValue(3, 'PLATFORM', 'Jo Leader');
      const { patch } = fakeRock;
      fakeRock.patch = async (url, body) => {
        const result = await patch(url, body);
        if (attribute('PLATFORM')('PATCH', url, body) && body.Value === 'Jo Leader') {
          // Rock encodes the submitted display name as a person alias GUID.
          fakeRock.setValue(501, 'PLATFORM', copiedGuid, 'Jo Leader');
        }
        return result;
      };
      const restoreDetail = interceptWrite(attribute('DESCRIPTION'), rockDown);
      try {
        const result = await copy(['3:DURATION', '3:PLATFORM'], true);
        expect(result.updated).toBe(0);
        expect(result.error).toMatch(/Could not finish this copy/);
        expect(result.failures[0]).toMatch(/This row was put back to how it was\.$/);
      } finally {
        restoreDetail();
        fakeRock.patch = patch;
      }
      expect(fakeRock.value(501, 'PLATFORM')).toBe(GUID);
      expect(fakeRock.value(501, 'DURATION')).toBe('25');
      expect(fakeRock.writes.filter(({ url }) => url === `/AttributeValues/${valueId(501, 'PLATFORM')}`).map(({ body }) => (body as any).Value)).toEqual(['Jo Leader', GUID]);
    });

    it('restores an originally empty field to empty', async () => {
      seedTarget({ DURATION: '25' });
      fakeRock.setValue(3, 'AUDIO', '<p>Source audio</p>');
      const restore = interceptWrite(attribute('AUDIO'), rockDown);
      try {
        const result = await copy(['3:DURATION']);
        expect(result.failures[0]).toMatch(/^Sermon · Audio: .* This row was put back to how it was\.$/);
      } finally {
        restore();
      }
      expect(fakeRock.value(501, 'DESCRIPTION')).toBe('');
      expect(fakeRock.value(501, 'DURATION')).toBe('25');
      expect(fakeRock.value(501, 'AUDIO')).toBeUndefined();
    });

    it('leaves a newer edit by someone else in place', async () => {
      seedTarget({ DURATION: '25' });
      const restore = interceptWrite(attribute('DESCRIPTION'), async () => {
        fakeRock.setValue(501, 'DURATION', '99');
        rockDown();
      });
      try {
        const result = await copy(['3:DURATION']);
        expect(result.failures[0]).toMatch(/^Sermon · Detail: .* Left as someone else changed it: Duration\.$/);
        expect(result.failures[0]).not.toMatch(/put back/);
      } finally {
        restore();
      }
      expect(fakeRock.value(501, 'DURATION')).toBe('99');
    });

    describe('a title matched through lineage, which Rock stores in two places', () => {
      const seedLineage = () => {
        seedTarget({ DURATION: '25', SIBLINGKEY: 'shared-sermon' });
        fakeRock.items.get(501)!.Title = 'Message';
        fakeRock.setValue(501, 'ACTIVITYTITLE', 'Message');
        fakeRock.setValue(3, 'SIBLINGKEY', 'shared-sermon');
      };
      const titleParts = () => [fakeRock.items.get(501)!.Title, fakeRock.value(501, 'ACTIVITYTITLE')];

      it('restores both the item Title and the activity title', async () => {
        seedLineage();
        const restore = interceptWrite(attribute('DURATION'), rockDown);
        try {
          const result = await copy(['3:ACTIVITYTITLE', '3:DURATION']);
          expect(result.failures[0]).toMatch(/^Sermon · Duration: .* This row was put back to how it was\.$/);
        } finally {
          restore();
        }
        expect(titleParts()).toEqual(['Message', 'Message']);
        expect(fakeRock.value(501, 'DURATION')).toBe('25');
      });

      it('takes back a title whose save errored after only the item Title changed', async () => {
        seedLineage();
        const restore = interceptWrite(attribute('ACTIVITYTITLE'), rockDown);
        try {
          const result = await copy(['3:ACTIVITYTITLE', '3:DURATION']);
          expect(result.error).toMatch(/Could not finish this copy/);
          expect(result.failures[0]).toMatch(/^Sermon · Title: .* This row was put back to how it was\.$/);
        } finally {
          restore();
        }
        expect(titleParts()).toEqual(['Message', 'Message']);
        expect(fakeRock.value(501, 'DURATION')).toBe('25');
      });

      it('re-reads before each title write: a Title typed in the classic editor between the two writes is left in place and named', async () => {
        seedLineage();
        let activityTitleWrites = 0;
        const restoreDuration = interceptWrite(attribute('DURATION'), rockDown);
        // The first write to the activity title is the copy's, the second is the rollback's; the editor saves Title right after it.
        const restoreEditor = interceptWrite((method, url, body) => attribute('ACTIVITYTITLE')(method, url, body) && ++activityTitleWrites === 2, () => { fakeRock.items.get(501)!.Title = 'Typed in the classic editor'; }, true);
        let titleWrites = 0;
        try {
          const result = await copy(['3:ACTIVITYTITLE', '3:DURATION']);
          expect(result.failures[0]).toMatch(/Left as someone else changed it: Title\.$/);
          expect(result.failures[0]).not.toMatch(/put back to how it was/);
          titleWrites = fakeRock.writes.filter(({ method, url }) => method === 'PATCH' && url === '/ContentChannelItems/501').length;
        } finally {
          restoreEditor();
          restoreDuration();
        }
        expect(fakeRock.items.get(501)!.Title).toBe('Typed in the classic editor');
        expect(fakeRock.value(501, 'ACTIVITYTITLE')).toBe('Message');
        expect(titleWrites).toBe(1);
      });

      it('names Title when its rollback write fails and another editor then sets that part to a third value', async () => {
        seedLineage();
        let titlePatches = 0;
        const restoreDuration = interceptWrite(attribute('DURATION'), rockDown);
        const restoreTitle = interceptWrite((method, url) => method === 'PATCH' && url === '/ContentChannelItems/501' && ++titlePatches > 1, () => {
          fakeRock.items.get(501)!.Title = 'Third value';
          rockDown();
        });
        try {
          const result = await copy(['3:ACTIVITYTITLE', '3:DURATION']);
          expect(result.failures[0]).toMatch(/Left as someone else changed it: Title\.$/);
          expect(result.failures[0]).not.toMatch(/^Sermon · Duration: .* This row was put back to how it was\.$/);
        } finally {
          restoreTitle();
          restoreDuration();
        }
        expect(fakeRock.items.get(501)!.Title).toBe('Third value');
      });

      it('names Title as not restored when its rollback fails', async () => {
        seedLineage();
        let titlePatches = 0;
        const restoreDuration = interceptWrite(attribute('DURATION'), rockDown);
        const restoreTitle = interceptWrite((method, url) => method === 'PATCH' && url === '/ContentChannelItems/501' && ++titlePatches > 1, rockDown);
        try {
          const result = await copy(['3:ACTIVITYTITLE', '3:DURATION']);
          expect(result.failures[0]).toMatch(/This row could not be fully put back\. Still holds copied values: Title\.$/);
        } finally {
          restoreTitle();
          restoreDuration();
        }
        expect(fakeRock.value(501, 'DURATION')).toBe('25');
      });
    });

    it('keeps a Rock write error even when the read-back shows another editor\'s value: puts the row back and stops', async () => {
      seedTarget({ DURATION: '25' });
      const restore = interceptWrite(attribute('DESCRIPTION'), () => {
        fakeRock.setValue(501, 'DESCRIPTION', '<p>Typed by someone else</p>');
        rockDown();
      });
      try {
        const result = await copy(['3:DURATION']);
        expect(result.error).toMatch(/Could not finish this copy/);
        expect(result.failures).toHaveLength(1);
        expect(result.failures[0]).toMatch(/^Sermon · Detail: Failed to save changes to Rock\. This row was put back to how it was\.$/);
      } finally {
        restore();
      }
      expect(fakeRock.value(501, 'DURATION')).toBe('25');
      expect(fakeRock.value(501, 'DESCRIPTION')).toBe('<p>Typed by someone else</p>');
    });

    it('does not overwrite a newer person written by someone else, even when the display text still shows the copied name', async () => {
      seedTarget({ DURATION: '25', PLATFORM: GUID }, 'Keep This Person');
      fakeRock.setValue(3, 'PLATFORM', 'Jo Leader');
      const NEWER = '9a8b7c6d-1111-4222-8333-444455556666';
      const restore = interceptWrite(attribute('DESCRIPTION'), () => {
        // The newer editor's GUID is stored, but the display text beside it still names the copied person.
        fakeRock.setValue(501, 'PLATFORM', NEWER, 'Jo Leader');
        rockDown();
      });
      try {
        const result = await copy(['3:DURATION', '3:PLATFORM'], true);
        expect(result.failures[0]).toMatch(/Left as someone else changed it: .+\.$/);
        expect(result.failures[0]).not.toMatch(/^.*Left as someone else changed it: Duration/);
      } finally {
        restore();
      }
      expect(fakeRock.value(501, 'PLATFORM')).toBe(NEWER);
      expect(fakeRock.value(501, 'DURATION')).toBe('25');
      expect(fakeRock.writes.some(({ url, body }) => url === `/AttributeValues/${valueId(501, 'PLATFORM')}` && (body as any)?.Value === GUID)).toBe(false);
    });

    it('re-checks the live value as the last step before writing, so an edit made after the rollback first looked is kept', async () => {
      seedTarget({ DURATION: '25' });
      const { get } = fakeRock;
      let armed = false;
      let looked = false;
      let intruded = false;
      fakeRock.get = async (url, params) => {
        if (armed && url === '/AttributeValues') looked = true;
        // The rollback has looked at the row and is about to write: the next read of it is its final check.
        if (armed && looked && !intruded && url === '/ContentChannelItems' && params?.$filter === 'Id eq 501') {
          intruded = true;
          // The classic editor saves without the field lock.
          fakeRock.setValue(501, 'DURATION', '99');
        }
        return get(url, params);
      };
      const restore = interceptWrite(attribute('DESCRIPTION'), () => { armed = true; rockDown(); });
      try {
        const result = await copy(['3:DURATION']);
        expect(result.failures[0]).toMatch(/Left as someone else changed it: Duration\.$/);
      } finally {
        restore();
        fakeRock.get = get;
      }
      expect(intruded).toBe(true);
      expect(fakeRock.value(501, 'DURATION')).toBe('99');
      expect(fakeRock.writes.filter(({ url }) => url === `/AttributeValues/${valueId(501, 'DURATION')}`)).toHaveLength(1);
    });

    it('stops and puts the row back when a field\'s write landed and then errored, even though its read-back shows the copied value', async () => {
      seedTarget({ DURATION: '25' });
      fakeRock.setValue(3, 'AUDIO', '<p>Source audio</p>');
      // Detail's write reaches Rock, then the response fails: the read-back finds the copied value there.
      const restore = interceptWrite(attribute('DESCRIPTION'), rockDown, true);
      try {
        const result = await copy(['3:DURATION']);
        expect(result.updated).toBe(0);
        expect(result.error).toMatch(/Could not finish this copy/);
        expect(result.failures).toEqual(['Sermon · Detail: Failed to save changes to Rock. This row was put back to how it was.']);
      } finally {
        restore();
      }
      expect(fakeRock.value(501, 'DURATION')).toBe('25');
      expect(fakeRock.value(501, 'DESCRIPTION') ?? '').toBe('');
      expect(fakeRock.value(501, 'AUDIO')).toBeUndefined();
    });

    it('names a field as changed by someone else when a third value reaches Rock right after its rollback write', async () => {
      seedTarget({ DURATION: '25' });
      let durationWrites = 0;
      const restoreDetail = interceptWrite(attribute('DESCRIPTION'), rockDown);
      // The second write to Duration is the rollback's. Rock has no compare-and-set (issue #253), so the
      // only check left is the read-back: another editor's save lands right after it.
      const restoreEditor = interceptWrite((method, url, body) => attribute('DURATION')(method, url, body) && ++durationWrites === 2, () => { fakeRock.setValue(501, 'DURATION', '99'); }, true);
      try {
        const result = await copy(['3:DURATION']);
        expect(result.failures[0]).toMatch(/Left as someone else changed it: Duration\.$/);
        expect(result.failures[0]).not.toMatch(/put back/);
      } finally {
        restoreEditor();
        restoreDetail();
      }
      expect(fakeRock.value(501, 'DURATION')).toBe('99');
    });

    it('does not roll back a field another editor had already set to the copied value', async () => {
      seedTarget({ DURATION: '25' });
      // Another editor makes the same Duration edit after the preview, before the copy saves it.
      const { get } = fakeRock;
      let swapped = false;
      fakeRock.get = async (url, params) => {
        if (!swapped && url === '/ContentChannelItems' && params?.$filter === 'Id eq 501') {
          swapped = true;
          fakeRock.setValue(501, 'DURATION', '35');
        }
        return get(url, params);
      };
      const restore = interceptWrite(attribute('DESCRIPTION'), rockDown);
      try {
        const result = await copy(['3:DURATION']);
        expect(result.failures).toHaveLength(1);
        expect(result.failures[0]).not.toMatch(/put back/);
      } finally {
        restore();
        fakeRock.get = get;
      }
      expect(swapped).toBe(true);
      expect(fakeRock.value(501, 'DURATION')).toBe('35');
      expect(fakeRock.writes.some(({ url }) => url === `/AttributeValues/${valueId(501, 'DURATION')}`)).toBe(false);
    });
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

  it('moves for Undo only while the activities to be passed are still there', async () => {
    const stale = { status: 'failed', reason: 'conflict', error: 'The order changed since this move was made, so it was not applied.' };
    for (const passing of [[3, 2], [2, 9], [2, 3, 9]]) {
      expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'down', passing })).toEqual(stale);
    }
    expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'up', passing: [2] })).toEqual(stale);
    expect(fakeRock.dataWrites()).toEqual([]);
    // The reload that follows reads Rock, not the plan cached before the change there.
    expect(fakeDataCache.invalidatedTags).toContain(planCacheTag(MNL_CHANNEL));

    expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'down', passing: [2, 3] })).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Worship', 'Welcome', 'Sermon']);
  });

  it('goes past all of them in one write when asked to, and past the nearest when not', async () => {
    expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'down', passing: [2, 3], whole: true })).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Worship', 'Sermon', 'Welcome']);
    expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'up', passing: [3, 2], whole: true })).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Welcome', 'Worship', 'Sermon']);

    fakeRock.writes = [];
    expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'down', passing: [3, 2], whole: true })).toMatchObject({ status: 'failed', reason: 'conflict' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([1, 2, 3])('puts the old order back when Rock refuses the row %s of a move past several', async (refused) => {
    const { patch } = fakeRock;
    let once = true;
    fakeRock.patch = async (url, body) => {
      if (once && url === `/ContentChannelItems/${refused}`) {
        once = false;
        throw new Error('Rock API error: 500');
      }
      return patch(url, body);
    };
    const orders = () => fakeRock.channelItems(MNL_CHANNEL).map(({ Id, Order }) => [Id, Order]);
    const before = orders();
    try {
      expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'down', passing: [2, 3], whole: true })).toMatchObject({ status: 'failed', reason: 'rock-error' });
    } finally {
      fakeRock.patch = patch;
    }
    expect(once).toBe(false);
    expect(orders()).toEqual(before);
  });

  it.each([
    ['leaves an order someone else has made since', () => void (fakeRock.items.get(1)!.Order = 9), [[2, 1], [3, 2], [1, 9]]],
    ['does not bring back an activity deleted since', () => void fakeRock.items.delete(2), [[1, 1], [3, 3]]],
  ])('after a move Rock stored in part, %s', async (_name, meanwhile, expected) => {
    const { patch, get } = fakeRock;
    let failed = false;
    fakeRock.patch = async (url, body) => {
      if (!failed && url === '/ContentChannelItems/3') {
        failed = true;
        // Row 3 is stored and its answer is lost.
        await patch(url, body);
        throw new Error('Rock API error: 500');
      }
      return patch(url, body);
    };
    fakeRock.get = async (url, params) => {
      if (failed && url === '/ContentChannelItems' && params?.$filter === `ContentChannelId eq ${MNL_CHANNEL}`) {
        fakeRock.get = get;
        meanwhile();
      }
      return get(url, params);
    };
    try {
      expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'down', passing: [2, 3], whole: true })).toMatchObject({ status: 'failed', reason: 'rock-error' });
    } finally {
      Object.assign(fakeRock, { patch, get });
    }
    expect(fakeRock.channelItems(MNL_CHANNEL).map(({ Id, Order }) => [Id, Order])).toEqual(expected);
  });

  it('moves for Undo a walk that stops short of the end of the runsheet', async () => {
    // Sermon stands beyond the one activity to pass.
    expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'down', passing: [2] })).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Worship', 'Welcome', 'Sermon']);

    // Worship stands beyond the two to pass, going up.
    fakeRock.addItem(MNL_CHANNEL, 9, 10, { ACTIVITYTITLE: 'Offering', DURATION: '5' }, 'Offering');
    expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 9, direction: 'up', passing: [3, 1] })).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Worship', 'Welcome', 'Offering', 'Sermon']);
  });

  it('leaves Roster rows and changes elsewhere out of the check of the activities to be passed', async () => {
    fakeRock.addItem(MNL_CHANNEL, 9, 2, { ACTIVITYTITLE: 'Roster: Service Director', DURATION: '0' }, 'Roster: Service Director');
    fakeRock.items.get(2)!.Order = 3;
    fakeRock.items.get(3)!.Order = 4;
    // Only Worship is to be passed: whatever stands beyond it does not matter.
    expect(await moveActivity({ channelId: MNL_CHANNEL, itemId: 2, direction: 'up', passing: [1] })).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Worship', 'Roster: Service Director', 'Welcome', 'Sermon']);
  });

  it.each([
    ['nothing', []],
    ['an id that is not a number', ['2']],
    ['a negative id', [-2]],
    ['a fraction', [2.5]],
    ['too many ids', Array.from({ length: MAX_MOVE_PASSING + 1 }, () => 2)],
  ])('writes nothing when the activities to be passed are %s', async (_name, passing) => {
    const result = await moveActivity({ channelId: MNL_CHANNEL, itemId: 1, direction: 'down', passing: passing as number[] });
    expect(result).toMatchObject({ status: 'failed', reason: 'invalid' });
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

  it.each([
    ['addActivity', () => addActivity({ channelId: MNL_CHANNEL, afterItemId: 1, title: '<p>Prayer</p>' })],
    ['duplicateActivity', () => duplicateActivity({ channelId: MNL_CHANNEL, itemId: 1 })],
  ])('%s without a request marker writes none', async (_name, run) => {
    expect(await run()).toMatchObject({ status: 'saved' });
    expect(fakeRock.writes.filter((write) => 'ForeignKey' in ((write.body as object | undefined) ?? {}))).toEqual([]);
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

  it.each([
    ['with a request key', { requestKey: 'restore-music' }],
    ['without one', {}],
  ])('brings back the music mark of an activity with no song picked, %s (issue 499)', async (_name, key) => {
    fakeRock.setValue(2, 'SONGITEMID', '0');
    const deleted = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 });
    const restored = await restoreActivity({ channelId: MNL_CHANNEL, snapshot: (deleted as any).restore, ...key });
    expect(restored).toMatchObject({ status: 'saved' });
    expect(fakeRock.value((restored as { itemId: number }).itemId, 'SONGITEMID')).toBe('0');
  });

  it('duplicates the music mark of an activity with no song picked, and gives none to one that is not music (issue 499)', async () => {
    fakeRock.setValue(2, 'SONGITEMID', '0');
    const music = await duplicateActivity({ channelId: MNL_CHANNEL, itemId: 2 });
    expect(fakeRock.value((music as { itemId: number }).itemId, 'SONGITEMID')).toBe('0');
    const plain = await duplicateActivity({ channelId: MNL_CHANNEL, itemId: 1 });
    expect(fakeRock.value((plain as { itemId: number }).itemId, 'SONGITEMID') ?? '').toBe('');
  });

  it('gives a repeated restore with the same request key the activity the first one made', async () => {
    const deleted = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 });
    const snapshot = (deleted as any).restore;
    const store = configureStore();

    const first = await restoreActivity({ channelId: MNL_CHANNEL, snapshot, requestKey: 'restore-a' });
    const writes = fakeRock.dataWrites().length;
    const again = await restoreActivity({ channelId: MNL_CHANNEL, snapshot, requestKey: 'restore-a' });

    expect(first).toMatchObject({ status: 'saved' });
    expect(again).toMatchObject({ status: 'saved', itemId: (first as { itemId: number }).itemId });
    expect(titles()).toEqual(['Welcome', 'Worship', 'Sermon']);
    expect(fakeRock.dataWrites()).toHaveLength(writes);
    expect(store.appended).toHaveLength(1);
  });

  it('makes one activity when the same request is sent twice at the same moment (issue 467)', async () => {
    const deleted = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 });
    const snapshot = (deleted as any).restore;
    const send = () => restoreActivity({ channelId: MNL_CHANNEL, snapshot, requestKey: 'both-at-once' });
    mockLock.waitMs = 60_000;
    const [one, two] = await Promise.all([send(), send()]);
    expect(one).toMatchObject({ status: 'saved' });
    expect(two).toMatchObject({ status: 'saved', itemId: (one as { itemId: number }).itemId });
    expect(titles()).toEqual(['Welcome', 'Worship', 'Sermon']);
  });

  it('makes the activity on a repeated restore when the first one wrote nothing', async () => {
    const deleted = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 });
    const snapshot = (deleted as any).restore;
    const originalPost = fakeRock.post;
    fakeRock.post = async () => {
      throw new Error('Rock API error: 500');
    };
    const first = await restoreActivity({ channelId: MNL_CHANNEL, snapshot, requestKey: 'restore-b' });
    fakeRock.post = originalPost;

    const again = await restoreActivity({ channelId: MNL_CHANNEL, snapshot, requestKey: 'restore-b' });

    expect(first).toMatchObject({ status: 'failed' });
    expect(again).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['Welcome', 'Worship', 'Sermon']);
  });

  describe('a restore that only half finished, sent again with the same request key', () => {
    const extraAttributes = [
      { Id: 7878, Key: 'MAININSTRUMENT', Name: 'Main Instrument', FieldTypeId: 1 },
      { Id: 7616, Key: 'LED WALL', Name: 'LED / Live Screens', FieldTypeId: 1 },
      { Id: 7617, Key: 'OVERLAYBROADCAST', Name: 'Overlay / Broadcast', FieldTypeId: 1 },
      { Id: 7618, Key: 'LIGHTING', Name: 'Lighting', FieldTypeId: 1 },
      { Id: 7700, Key: 'HOST', Name: 'Host', FieldTypeId: 18 },
    ];
    const { get, post, patch, del } = fakeRock;

    beforeEach(() => {
      ATTRIBUTES.push(...extraAttributes);
      const notes = {
        PLATFORM: '0b6f1c1e-1111-4222-8333-944445555666',
        HOST: '7c9d2e4f-aaaa-4bbb-8ccc-9dddeeeefff0',
        DESCRIPTION: '<p>Two songs</p>',
        MAININSTRUMENT: '<p>Keys</p>',
        'LED WALL': '<p>Lyrics</p>',
        OVERLAYBROADCAST: '<p>Lower third</p>',
        LIGHTING: '<p>Blue wash</p>',
        AUDIO: '<p>Band up</p>',
        SIBLINGKEY: 'sib-2',
      };
      for (const [key, value] of Object.entries(notes)) fakeRock.setValue(2, key, value);
    });

    afterEach(() => {
      ATTRIBUTES.splice(-extraAttributes.length);
      Object.assign(fakeRock, { get, post, patch, del });
    });

    /** Everything a person would miss: its place (the row above), title and every stored value. */
    const activity = (itemId: number) => {
      const rows = fakeRock.channelItems(MNL_CHANNEL);
      return {
        after: rows[rows.findIndex((row) => row.Id === itemId) - 1]?.Id ?? null,
        title: fakeRock.items.get(itemId)!.Title,
        values: Object.fromEntries(ATTRIBUTES.map(({ Key }) => [Key, fakeRock.value(itemId, Key)])),
      };
    };
    const rowCount = () => fakeRock.channelItems(MNL_CHANNEL).length;
    const worships = () => fakeRock.channelItems(MNL_CHANNEL).filter((item) => item.Title === 'Worship');

    async function deleteWorship() {
      const deleted = activity(2);
      const result = await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 });
      const snapshot = (result as any).restore;
      return { deleted, snapshot, restore: () => restoreActivity({ channelId: MNL_CHANNEL, snapshot, requestKey: 'restore-half' }) };
    }

    const refuseTheDetail = () => {
      fakeRock.post = async (url, body) => {
        if (url === '/AttributeValues' && body.AttributeId === 10266) throw new Error('Rock API error: 500');
        return post(url, body);
      };
    };

    it('takes the incomplete row out when Rock refuses a field, so the retry leaves one whole activity', async () => {
      const { deleted, restore } = await deleteWorship();
      refuseTheDetail();

      expect(await restore()).toMatchObject({ status: 'failed', reason: 'rock-error' });
      expect(worships()).toEqual([]);
      fakeRock.post = post;
      const again = await restore();

      expect(again).toMatchObject({ status: 'saved' });
      expect(worships()).toHaveLength(1);
      expect(activity((again as { itemId: number }).itemId)).toEqual(deleted);
    });

    const isDoneMark = (url: string, body: any) => url.startsWith('/ContentChannelItems/') && typeof body.ForeignKey === 'string';
    const down = () => {
      throw new Error('Rock API error: 500');
    };

    /** Restores, sends every field, then never gets an answer to the request `hangs` picks. */
    async function stoppedCall(restore: () => Promise<unknown>, method: 'post' | 'patch', hangs: (url: string, body: any) => boolean) {
      const send = fakeRock[method];
      let stop = () => {};
      const stopped = new Promise<void>((resolve) => {
        stop = resolve;
      });
      fakeRock[method] = async (url, body) => {
        if (!hangs(url, body)) return send(url, body);
        stop();
        return new Promise(() => {});
      };
      void restore();
      await stopped;
      fakeRock[method] = send;
    }

    /** Exactly one row, the one the first call made, holding everything that was deleted. */
    async function expectOneWholeRow(result: unknown, first: number, deleted: ReturnType<typeof activity>) {
      expect(result).toMatchObject({ status: 'saved', itemId: first });
      expect(worships().map((item) => item.Id)).toEqual([first]);
      expect(rowCount()).toBe(3);
      expect(activity(first)).toEqual(deleted);
    }

    const restoredEntries = (store: ReturnType<typeof configureStore>) =>
      store.appended.flatMap((body) => body.p_entries).filter((entry) => entry.summary.startsWith('Restored'));

    it.each(['refuses the done mark', 'stops before the done mark'])(
      'answers the same row, with one history entry, when Rock %s of a complete row',
      async (how) => {
        const store = configureStore();
        const { deleted, restore } = await deleteWorship();
        if (how.startsWith('refuses')) {
          fakeRock.patch = async (url, body) => (isDoneMark(url, body) ? down() : patch(url, body));
          expect(await restore()).toMatchObject({ status: 'saved' });
          fakeRock.patch = patch;
        } else {
          await stoppedCall(restore, 'patch', isDoneMark);
        }
        const [first] = worships();
        expect(activity(first.Id)).toEqual(deleted);

        await expectOneWholeRow(await restore(), first.Id, deleted);
        expect(restoredEntries(store)).toHaveLength(1);
        const writes = fakeRock.dataWrites().length;
        await expectOneWholeRow(await restore(), first.Id, deleted);
        expect(fakeRock.dataWrites()).toHaveLength(writes);
      },
    );

    it.each(['before', 'after'])(
      'takes out the row it made when a field save gets no answer %s Rock stored it, and the same key makes one whole activity',
      async (when) => {
        const store = configureStore();
        const { deleted, restore } = await deleteWorship();
        fakeRock.post = async (url, body) => {
          if (url !== '/AttributeValues' || body.AttributeId !== 10266) return post(url, body);
          if (when === 'after') await post(url, body);
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        };

        expect(await restore()).toMatchObject({ status: 'failed', reason: 'rock-error' });
        expect(worships()).toEqual([]);
        expect(restoredEntries(store)).toHaveLength(0);
        fakeRock.post = post;
        const again = await restore();

        expect(again).toMatchObject({ status: 'saved' });
        const { itemId } = again as { itemId: number };
        expect(worships().map((item) => item.Id)).toEqual([itemId]);
        expect(rowCount()).toBe(3);
        expect(activity(itemId)).toEqual(deleted);
        expect(restoredEntries(store)).toHaveLength(1);
      },
    );

    it.each(['a row it just made', 'a row an earlier call left'])(
      'answers failed, and keeps the row, when the done mark and the read after it both fail on %s',
      async (which) => {
        const store = configureStore();
        const { deleted, restore } = await deleteWorship();
        if (which.includes('left')) await stoppedCall(restore, 'post', (url) => url === '/AttributeValues');
        fakeRock.patch = async (url, body) => {
          if (!isDoneMark(url, body)) return patch(url, body);
          fakeRock.get = async () => down();
          return down();
        };

        expect(await restore()).toMatchObject({ status: 'failed', reason: 'rock-error', error: 'It could not be confirmed.' });
        Object.assign(fakeRock, { get, patch });
        const [first] = worships();
        expect(activity(first.Id)).toEqual(deleted);

        await expectOneWholeRow(await restore(), first.Id, deleted);
        expect(restoredEntries(store)).toHaveLength(1);
      },
    );

    it('finishes the same row when a field was refused and taking the row out failed too', async () => {
      const { deleted, restore } = await deleteWorship();
      refuseTheDetail();
      fakeRock.del = async () => down();

      expect(await restore()).toMatchObject({ status: 'failed', error: expect.stringContaining('incomplete row may remain') });
      const [first] = worships();
      expect(fakeRock.value(first.Id, 'DESCRIPTION')).toBeUndefined();
      // Refused again: the row is not taken out, and is still there to finish.
      fakeRock.del = del;
      expect(await restore()).toMatchObject({ status: 'failed', error: expect.stringContaining('incomplete row may remain') });
      expect(worships().map((item) => item.Id)).toEqual([first.Id]);
      fakeRock.post = post;

      await expectOneWholeRow(await restore(), first.Id, deleted);
    });

    it('finishes the same row when the first call stopped right after creating it', async () => {
      const store = configureStore();
      const { deleted, restore } = await deleteWorship();
      await stoppedCall(restore, 'post', (url) => url === '/AttributeValues');
      const [first] = worships();

      await expectOneWholeRow(await restore(), first.Id, deleted);
      expect(restoredEntries(store)).toHaveLength(1);
    });

    it('finishes the row when the create went through and its answer was lost', async () => {
      const { deleted, restore } = await deleteWorship();
      fakeRock.post = async (url, body) => {
        const result = await post(url, body);
        return url === '/ContentChannelItems' ? down() : result;
      };
      expect(await restore()).toMatchObject({ status: 'failed', reason: 'rock-error' });
      fakeRock.post = post;
      const [first] = worships();

      await expectOneWholeRow(await restore(), first.Id, deleted);
    });

    it('keeps what someone else saved on the unfinished row', async () => {
      const { restore } = await deleteWorship();
      await stoppedCall(restore, 'post', (url) => url === '/AttributeValues');
      const [first] = worships();
      fakeRock.setValue(first.Id, 'DESCRIPTION', '<p>Three songs</p>');
      fakeRock.setValue(first.Id, 'DURATION', '25');
      fakeRock.setValue(first.Id, 'SONGITEMID', '900');
      fakeRock.items.get(first.Id)!.Title = 'Response';

      expect(await restore()).toMatchObject({ status: 'saved', itemId: first.Id });
      expect(fakeRock.value(first.Id, 'DESCRIPTION')).toBe('<p>Three songs</p>');
      expect(fakeRock.value(first.Id, 'DURATION')).toBe('25');
      expect(fakeRock.value(first.Id, 'SONGITEMID')).toBe('900');
      expect(fakeRock.items.get(first.Id)!.Title).toBe('Response');
      expect(fakeRock.value(first.Id, 'ACTIVITYTITLE')).toBeUndefined();
      expect(fakeRock.value(first.Id, 'AUDIO')).toBe('<p>Band up</p>');
      expect(rowCount()).toBe(3);
    });

    it('leaves the row in place when a retry finished it before the first call failed a field', async () => {
      const { deleted, restore } = await deleteWorship();
      let refuse = () => {};
      let held = () => {};
      const holding = new Promise<void>((resolve) => {
        held = resolve;
      });
      fakeRock.post = async (url, body) => {
        if (url !== '/AttributeValues' || body.AttributeId !== 10266) return post(url, body);
        fakeRock.post = post;
        held();
        return new Promise((_resolve, reject) => {
          refuse = () => reject(new Error('Rock API error: 500'));
        });
      };

      const first = restore();
      await holding;
      const [row] = worships();
      await expectOneWholeRow(await restore(), row.Id, deleted);
      refuse();

      expect(await first).toMatchObject({ status: 'failed' });
      expect(worships().map((item) => item.Id)).toEqual([row.Id]);
      expect(activity(row.Id)).toEqual(deleted);
    });

    it('does not answer saved for a row the first call took out before the retry could mark it done', async () => {
      const { deleted, restore } = await deleteWorship();
      /** Holds the first request `picks` matches until `release`, then lets `settle` answer it. */
      const hold = (method: 'post' | 'patch', picks: (url: string, body: any) => boolean, settle: (url: string, body: any) => Promise<unknown>) => {
        const send = fakeRock[method];
        let release = () => {};
        let held = () => {};
        const holding = new Promise<void>((resolve) => {
          held = resolve;
        });
        fakeRock[method] = async (url, body) => {
          if (!picks(url, body)) return send(url, body);
          fakeRock[method] = send;
          await new Promise<void>((resolve) => {
            release = resolve;
            held();
          });
          return settle(url, body);
        };
        return { holding, release: () => release() };
      };
      const field = hold('post', (url, body) => url === '/AttributeValues' && body.AttributeId === 10266, async () => down());
      const first = restore();
      await field.holding;
      const mark = hold('patch', isDoneMark, (url, body) => patch(url, body));
      const second = restore();
      await mark.holding;
      field.release();
      expect(await first).toMatchObject({ status: 'failed' });
      expect(worships()).toEqual([]);
      mark.release();

      expect(await second).toMatchObject({ status: 'failed', reason: 'rock-error' });
      const again = await restore();
      expect(again).toMatchObject({ status: 'saved' });
      const { itemId } = again as { itemId: number };
      expect(worships().map((item) => item.Id)).toEqual([itemId]);
      expect(activity(itemId)).toEqual(deleted);
    });

    it('creates the row approved, pending, and after moving the rows below it, which a refusal stops', async () => {
      const { restore } = await deleteWorship();
      // Another activity took the freed place, so the rows from there down have to move.
      await addActivity({ channelId: MNL_CHANNEL, afterItemId: 1, title: '<p>Prayer</p>' });
      fakeRock.channels.get(MNL_CHANNEL)!.ItemsManuallyOrdered = false;
      const creates = () => fakeRock.writes.filter((write) => write.method === 'POST' && write.url === '/ContentChannelItems');
      const made = creates().length;
      fakeRock.patch = async (url, body) => ('Order' in body && url.startsWith('/ContentChannelItems/') ? down() : patch(url, body));

      expect(await restore()).toMatchObject({ status: 'failed', reason: 'rock-error' });
      expect(creates()).toHaveLength(made);
      fakeRock.patch = patch;
      expect(await restore()).toMatchObject({ status: 'saved' });

      expect(titles()).toEqual(['Welcome', 'Worship', 'Prayer', 'Sermon']);
      expect(fakeRock.writes).toContainEqual({ method: 'PATCH', url: `/ContentChannels/${MNL_CHANNEL}`, body: { ItemsManuallyOrdered: true } });
      expect(creates().at(-1)!.body).toMatchObject({ Status: 2, ForeignKey: 'v3pend:restore-half' });
    });

    it('drops the cached plan when the create went through and its answer was lost', async () => {
      const { restore } = await deleteWorship();
      fakeRock.post = async (url, body) => {
        const result = await post(url, body);
        if (url !== '/ContentChannelItems') return result;
        fakeDataCache.invalidatedTags.length = 0;
        return down();
      };

      expect(await restore()).toMatchObject({ status: 'failed' });
      expect(fakeDataCache.invalidatedTags).toContain(planCacheTag(MNL_CHANNEL));
    });

    it('restores onto a runsheet left empty, and answers the same row again', async () => {
      const { snapshot, restore } = await deleteWorship();
      await deleteActivity({ channelId: MNL_CHANNEL, itemId: 1 });
      await deleteActivity({ channelId: MNL_CHANNEL, itemId: 3 });
      expect(rowCount()).toBe(0);

      const result = await restore();

      expect(result).toMatchObject({ status: 'saved' });
      const { itemId } = result as { itemId: number };
      expect(fakeRock.items.get(itemId)).toMatchObject({ Title: 'Worship', ContentChannelTypeId: 13 });
      expect(fakeRock.value(itemId, 'DESCRIPTION')).toBe(snapshot.attributeValues.DESCRIPTION);
      expect(await restore()).toMatchObject({ status: 'saved', itemId });
      expect(rowCount()).toBe(1);
    });
  });

  it('rejects a request key too long for the marker, and writes nothing', async () => {
    const result = await restoreActivity({
      channelId: MNL_CHANNEL,
      snapshot: { title: '<p>Back</p>', durationMinutes: 2, songItemId: null, attributeValues: {}, afterItemId: null, position: 0 },
      requestKey: 'k'.repeat(65),
    });
    expect(result).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(fakeRock.dataWrites()).toEqual([]);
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

describe('a delete that says what the person saw', () => {
  const WORSHIP = { ACTIVITYTITLE: '<p>Worship</p>', DURATION: '20', SONGITEMID: '555', PLATFORM: 'Jo Leader', DESCRIPTION: '', AUDIO: '' };
  const { get } = fakeRock;
  afterEach(() => {
    fakeRock.get = get;
  });
  const remove = (baseFields: Record<string, string>) => deleteActivity({ channelId: MNL_CHANNEL, itemId: 2, baseFields });

  it('deletes a row that still reads the same', async () => {
    expect(await remove(WORSHIP)).toMatchObject({ status: 'saved', itemId: 2 });
    expect(titles()).toEqual(['Welcome', 'Sermon']);
  });

  it('knows a person by the name shown', async () => {
    fakeRock.setValue(2, 'PLATFORM', '0b6f1c1e-1111-4222-8333-944445555666', 'Sam Example');
    expect(await remove({ ...WORSHIP, PLATFORM: 'Sam Example' })).toMatchObject({ status: 'saved' });
  });

  it('knows a person Rock keeps only the key of by the name a plan looks up, and sees another person', async () => {
    const [sam, ana] = ['0b6f1c1e-1111-4222-8333-944445555666', '7c9d2e4f-aaaa-4bbb-8ccc-9dddeeeefff0'];
    fakeRock.get = async (url, params) =>
      url === '/AttributeValues' && String(params?.$filter).startsWith('Value eq')
        ? [{ Value: sam, PersistedTextValue: 'Sam Example' }, { Value: ana, PersistedTextValue: 'Ana Example' }].filter(({ Value }) => String(params?.$filter).includes(Value))
        : get(url, params);
    fakeRock.setValue(2, 'PLATFORM', ana);
    expect(await remove({ ...WORSHIP, PLATFORM: 'Sam Example' })).toMatchObject({ status: 'failed', reason: 'conflict' });
    fakeRock.setValue(2, 'PLATFORM', sam);
    expect(await remove({ ...WORSHIP, PLATFORM: 'Sam Example' })).toMatchObject({ status: 'saved' });
  });

  it.each([
    ['a key', '0b6f1c1e-1111-4222-8333-944445555666'],
    ['a number', '1234'],
  ])('knows a person whose readable text in Rock is itself %s', async (_what, key) => {
    fakeRock.get = async (url, params) =>
      url === '/AttributeValues' && String(params?.$filter).startsWith('Value eq') ? [{ Value: key, PersistedTextValue: 'Sam Example' }] : get(url, params);
    fakeRock.setValue(2, 'PLATFORM', key, key);
    expect(await remove({ ...WORSHIP, PLATFORM: 'Ana Example' })).toMatchObject({ status: 'failed', reason: 'conflict' });
    expect(await remove({ ...WORSHIP, PLATFORM: 'Sam Example' })).toMatchObject({ status: 'saved' });
  });

  it.each([
    ['DURATION', 'abc', '0'],
    ['DURATION', '-5', '0'],
    ['DURATION', '5 min', '5'],
    ['SONGITEMID', '0', ''],
    ['SONGITEMID', 'x', ''],
  ])('takes a %s stored as %j as the plan shows it', async (key, stored, shown) => {
    fakeRock.setValue(2, key, stored);
    expect(await remove({ ...WORSHIP, [key]: key === 'DURATION' ? '7' : '9' })).toMatchObject({ status: 'failed', reason: 'conflict' });
    expect(await remove({ ...WORSHIP, [key]: shown })).toMatchObject({ status: 'saved' });
  });

  it.each([
    ['ACTIVITYTITLE', '<p>Worship set</p>'],
    ['DURATION', '25'],
    ['SONGITEMID', '556'],
    ['PLATFORM', 'Sam Example'],
    ['AUDIO', '<p>Two mics</p>'],
  ])('keeps a row whose %s was changed since', async (key, value) => {
    fakeRock.setValue(2, key, value);
    expect(await remove(WORSHIP)).toEqual({ status: 'failed', reason: 'conflict', error: 'It was changed since, so it was left as it is. Check it and try again.' });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(2, key)).toBe(value);
  });

  it('sees an edit that lands while the delete is being prepared', async () => {
    fakeRock.get = async (url, params) => {
      const answer = await get(url, params);
      if (url === '/Attributes') fakeRock.setValue(2, 'AUDIO', '<p>Just now</p>');
      return answer;
    };
    expect(await remove(WORSHIP)).toMatchObject({ status: 'failed', reason: 'conflict' });
    expect(titles()).toContain('Worship');
  });
});

describe('an answer from Rock that is not a list', () => {
  const { get } = fakeRock;
  afterEach(() => {
    fakeRock.get = get;
  });
  const snapshot = { title: '<p>X</p>', durationMinutes: 1, songItemId: null, attributeValues: {}, afterItemId: null, position: 0 };

  it.each([
    ['addActivity', () => addActivity({ channelId: MNL_CHANNEL, title: '<p>New</p>' })],
    ['moveActivity', () => moveActivity({ channelId: MNL_CHANNEL, itemId: 2, direction: 'up' as const })],
    ['duplicateActivity', () => duplicateActivity({ channelId: MNL_CHANNEL, itemId: 2 })],
    ['deleteActivity', () => deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 })],
    ['restoreActivity', () => restoreActivity({ channelId: MNL_CHANNEL, snapshot, requestKey: 'k' })],
  ])('stops %s as a Rock error and writes nothing', async (_name, run) => {
    for (const answer of [null, 'text', {}]) {
      fakeRock.get = async (url, params) => (url === '/ContentChannelItems' ? answer : get(url, params));
      expect(await run()).toMatchObject({ status: 'failed', reason: 'rock-error' });
    }
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('deletes nothing when the columns to compare cannot be read', async () => {
    fakeRock.get = async (url, params) => (url === '/Attributes' ? null : get(url, params));
    expect(await deleteActivity({ channelId: MNL_CHANNEL, itemId: 2, baseFields: {} })).toMatchObject({ status: 'failed', reason: 'rock-error' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('still adds to a runsheet with no activities', async () => {
    fakeRock.items.clear();
    expect(await addActivity({ channelId: MNL_CHANNEL, title: '<p>First</p>' })).toMatchObject({ status: 'saved' });
    expect(titles()).toEqual(['First']);
  });
});

describe('activity actions by a caller who may not write', () => {
  const REFUSAL = { status: 'failed', reason: 'unauthorized', error: 'Rock writes are not available on this path.' };
  const reader = { ...editorSession('MNL'), personId: 1, personIds: [1] } as never;
  afterEach(() => {
    jest.restoreAllMocks();
  });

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
    [
      'addActivity as a heading',
      () => addActivity({ channelId: MNL_CHANNEL, afterItemId: 1, title: '<p>Heading</p>', section: { kind: 'none' } }),
    ],
  ])('%s is refused before any lock is asked for or any item changes', async (_name, run) => {
    const lock = jest.spyOn(fieldLock, 'acquireFieldLock');
    const before = titles();
    fakeRock.reads = [];
    expect(await runAsCaller(reader, run)).toEqual(REFUSAL);
    expect(fakeRock.reads.filter((url) => url.startsWith('/ContentChannelItems'))).toEqual([]);
    expect(lock).not.toHaveBeenCalled();
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(titles()).toEqual(before);
  });
});

describe('activity actions by a caller who may write', () => {
  it('adds the activity for a caller whose run may write', async () => {
    const writer = { ...editorSession('MNL'), personId: 1, personIds: [1] } as never;
    const result = await runAsCaller(writer, () => addActivity({ channelId: MNL_CHANNEL, title: '<p>Written</p>' }), { writes: true });
    expect(result).toMatchObject({ status: 'saved' });
    expect(fakeRock.dataWrites().length).toBeGreaterThan(0);
  });
});
