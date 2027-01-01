import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import {
  ATTRIBUTES,
  BNE_CHANNEL,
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
jest.mock('@/server-actions/internal/rockPreacherNotesAttribute', () => ({ getPreacherNotesAttributeValue: jest.fn() }));
jest.mock('@/server-actions/v3/internal/rosterCache', () => ({ readSharedRosterAssignments: jest.fn() }));
jest.mock('@/constants/server', () => ({
  ...jest.requireActual<any>('@/constants/server'),
  ROCK_API_URL: 'https://rock-preview.favor.church/api',
}));

import { getPreacherNotesAttributeValue } from '@/server-actions/internal/rockPreacherNotesAttribute';
import { readSharedRosterAssignments } from '@/server-actions/v3/internal/rosterCache';
import { PLAN_CACHE_REVALIDATE_SECONDS, planCacheTag } from '@/server-actions/v3/internal/planCache';
import { addActivity, deleteActivity, moveActivity } from './activities';
import { applyOfflineBatch } from './applyOfflineBatch';
import { getServicePlan } from './getServicePlan';
import { saveField } from './saveField';

const mockSession = jest.mocked(getRockSession);
const mockNotes = jest.mocked(getPreacherNotesAttributeValue);
const mockRoster = jest.mocked(readSharedRosterAssignments);
const NOTES = [{ name: 'Secret sermon.pdf', path: 'BinaryFile/0b9c3f5e-0000-4000-8000-0000000000aa' }];
const originalFetch = global.fetch;

async function plan(channelId = MNL_CHANNEL) {
  const result = await getServicePlan(channelId);
  if (!result.success) throw new Error(result.error);
  return result.plan;
}

const audioOf = async (itemId: number) => (await plan()).activities.find((a) => a.id === itemId)?.fields.AUDIO;
const itemReads = () => fakeRock.reads.filter((url) => url === '/ContentChannelItems').length;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seedRunsheets();
  unconfigureStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
  mockNotes.mockResolvedValue(NOTES);
  mockRoster.mockResolvedValue({ success: true, rockManaged: true, linked: true, scheduleId: 1, isoDate: '2026-08-16', roles: [] });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = originalFetch;
});

describe('shared plan cache', () => {
  it('keys the entry by channel id alone, tags it per channel and keeps the refresh window at 60 seconds or less', async () => {
    await plan();

    expect(fakeDataCache.options).toEqual([{ tags: [planCacheTag(MNL_CHANNEL)], revalidate: PLAN_CACHE_REVALIDATE_SECONDS }]);
    expect(PLAN_CACHE_REVALIDATE_SECONDS).toBeLessThanOrEqual(60);
    expect([...fakeDataCache.entries.keys()]).toHaveLength(1);
    expect([...fakeDataCache.entries.keys()][0]).toContain(String(MNL_CHANNEL));
  });

  it('serves a second person from the cache without reading the runsheet from Rock again', async () => {
    await plan();
    expect(itemReads()).toBe(1);

    mockSession.mockResolvedValue(viewerSession());
    const second = await plan();

    expect(itemReads()).toBe(1);
    expect(fakeDataCache.fills).toBe(1);
    expect(second.activities).toHaveLength(3);
  });

  it('reports when Rock was read, not when the cached copy was served', async () => {
    const first = await plan();
    await new Promise((resolve) => setTimeout(resolve, 15));
    const second = await plan();

    expect(second.loadedAt).toBe(first.loadedAt);
  });

  it('checks access on every request: a refused person gets No access and nothing from a cache an editor filled', async () => {
    await plan();
    expect(fakeDataCache.entries.size).toBe(1);
    const readsBefore = fakeRock.reads.length;
    fakeDataCache.options.length = 0;

    mockSession.mockResolvedValue(editorSession('BNE'));
    const refused = await getServicePlan(MNL_CHANNEL);

    expect(refused).toMatchObject({ success: false, notFound: true });
    expect(JSON.stringify(refused)).not.toContain('Welcome');
    expect(JSON.stringify(refused)).not.toContain('Mics on');
    // The cache was never consulted for the refused person, and its entry was untouched.
    expect(fakeDataCache.options).toEqual([]);
    expect(fakeDataCache.entries.size).toBe(1);
    expect(fakeRock.reads.slice(readsBefore).every((url) => url.startsWith('/ContentChannels/'))).toBe(true);
    expect(mockNotes).toHaveBeenCalledTimes(1);
  });

  it('returns no cached data to a signed-out caller', async () => {
    await plan();
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));

    const result = await getServicePlan(MNL_CHANNEL);

    expect(result).toMatchObject({ success: false });
    expect('plan' in result).toBe(false);
  });

  it('never gives preacher notes to a person without access, even when an entitled person filled the cache', async () => {
    const editorPlan = await plan();
    expect(editorPlan.preacherNotes).toEqual(NOTES);
    expect(mockNotes).toHaveBeenCalledTimes(1);

    mockSession.mockResolvedValue(viewerSession());
    const viewerPlan = await plan();

    expect(viewerPlan.canEdit).toBe(false);
    expect('preacherNotes' in viewerPlan).toBe(false);
    expect(JSON.stringify(viewerPlan)).not.toContain('Secret sermon');
    expect(mockNotes).toHaveBeenCalledTimes(1);
    expect(fakeDataCache.contents()).not.toContain('Secret sermon');
    expect(fakeDataCache.contents()).not.toContain('BinaryFile/');
  });

  it('keeps a restricted preacher-notes attribute value out of the shared entry', async () => {
    ATTRIBUTES.push({ Id: 9901, Key: 'PreacherNotes', Name: 'Preacher Notes', FieldTypeId: 1 });
    try {
      fakeRock.setValue(3, 'PreacherNotes', '<p>Restricted sermon text</p>');
      for (const session of [editorSession('MNL'), viewerSession()]) {
        mockSession.mockResolvedValue(session);
        expect(JSON.stringify(await plan())).not.toContain('Restricted sermon text');
      }
      expect(fakeDataCache.contents()).not.toContain('Restricted sermon text');
    } finally {
      ATTRIBUTES.pop();
    }
  });

  it.each([
    ['/ContentChannelItems', null],
    ['/ContentChannelItems', 'text'],
    ['/ContentChannelItems', {}],
    ['/Attributes', null],
  ])('does not read or cache an answer that is not a list as empty: %s %j', async (path, answer) => {
    const original = fakeRock.get;
    fakeRock.get = async (url, params) => (url === path ? answer : original(url, params));
    try {
      expect(await getServicePlan(MNL_CHANNEL)).toEqual({ success: false, error: 'Could not load this service plan right now.' });
      expect(fakeDataCache.entries.size).toBe(0);
    } finally {
      fakeRock.get = original;
    }
    expect((await plan()).activities).toHaveLength(3);
  });

  it('still shows and caches a runsheet with no activities', async () => {
    fakeRock.items.clear();
    expect((await plan()).activities).toEqual([]);
    expect(fakeDataCache.entries.size).toBe(1);
  });

  it('does not cache a failed load', async () => {
    const original = fakeRock.get;
    fakeRock.get = async (url, params) => {
      if (url === '/ContentChannelItems') throw new Error('Rock API error: 500 boom');
      return original(url, params);
    };
    try {
      const failed = await getServicePlan(MNL_CHANNEL);
      expect(failed).toEqual({ success: false, error: 'Could not load this service plan right now.' });
      expect(fakeDataCache.entries.size).toBe(0);
    } finally {
      fakeRock.get = original;
    }
    expect((await plan()).activities).toHaveLength(3);
  });
});

describe('plan writes invalidate the shared entry', () => {
  it('shows a saved field on the next read, and drops the channel tag and router cache', async () => {
    expect(await audioOf(1)).toBe('<p>Mics on</p>');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mics off</p>' });

    expect(result.status).toBe('saved');
    expect(fakeDataCache.invalidatedTags).toEqual([planCacheTag(MNL_CHANNEL)]);
    expect(fakeDataCache.invalidatedPaths).toEqual([`/services/${MNL_CHANNEL}`, '/runsheet']);
    expect(await audioOf(1)).toBe('<p>Mics off</p>');
  });

  it('invalidates only the written channel', async () => {
    mockSession.mockResolvedValue(editorSession('BNE'));
    await plan(BNE_CHANNEL);
    mockSession.mockResolvedValue(editorSession('MNL'));
    await plan(MNL_CHANNEL);
    expect(fakeDataCache.entries.size).toBe(2);

    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>x</p>' });

    expect(fakeDataCache.invalidatedTags).toEqual([planCacheTag(MNL_CHANNEL)]);
    expect(fakeDataCache.entries.size).toBe(1);
  });

  it.each([
    ['addActivity', () => addActivity({ channelId: MNL_CHANNEL, title: '<p>Announcements</p>' }), (titles: string[]) => titles.includes('<p>Announcements</p>')],
    ['moveActivity', () => moveActivity({ channelId: MNL_CHANNEL, itemId: 2, direction: 'up' }), (titles: string[]) => titles[0] === '<p>Worship</p>'],
    ['deleteActivity', () => deleteActivity({ channelId: MNL_CHANNEL, itemId: 2 }), (titles: string[]) => !titles.includes('<p>Worship</p>')],
  ])('shows %s on the next read', async (_name, write, reflects) => {
    await plan();

    const result = await write();

    expect(result.status).toBe('saved');
    expect(fakeDataCache.invalidatedTags).toEqual([planCacheTag(MNL_CHANNEL)]);
    expect(reflects((await plan()).activities.map((a) => a.title))).toBe(true);
  });

  it('shows an applied offline batch on the next read', async () => {
    await plan();

    const result = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [{ opId: 'a', kind: 'saveField', itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Offline edit</p>' }],
    });

    expect(result.success).toBe(true);
    expect(fakeDataCache.invalidatedTags).toEqual([planCacheTag(MNL_CHANNEL)]);
    expect(await audioOf(1)).toBe('<p>Offline edit</p>');
  });

  it('invalidates after an offline batch where only some ops saved, and not when none did', async () => {
    const mixed = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [
        { opId: 'a', kind: 'saveField', itemId: 1, field: 'AUDIO', baseValue: '<p>stale base</p>', value: '<p>x</p>' },
        { opId: 'b', kind: 'saveField', itemId: 3, field: 'DESCRIPTION', baseValue: '<p>Series 3</p>', value: '<p>Series 4</p>' },
      ],
    });
    expect(mixed.results.map((r) => r.result.status)).toEqual(['conflict', 'saved']);
    expect(fakeDataCache.invalidatedTags).toEqual([planCacheTag(MNL_CHANNEL)]);

    fakeDataCache.reset();
    const none = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [{ opId: 'c', kind: 'saveField', itemId: 1, field: 'AUDIO', baseValue: '<p>stale base</p>', value: '<p>y</p>' }],
    });
    expect(none.results[0].result.status).toBe('conflict');
    expect(fakeDataCache.invalidatedTags).toEqual([]);
  });

  it('invalidates nothing when the save is refused or conflicts before any write reaches Rock', async () => {
    await plan();
    const cached = fakeDataCache.entries.size;
    const cases: Array<() => Promise<{ status?: string; success?: boolean }>> = [
      // refused: a viewer
      async () => {
        mockSession.mockResolvedValueOnce(viewerSession());
        return saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>x</p>' });
      },
      // conflict: the base is not what Rock holds
      () => saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>old</p>', value: '<p>x</p>' }),
      // invalid input
      () => saveField({ channelId: -1, itemId: 1, field: 'AUDIO', baseValue: null, value: '' }),
      // not found
      () => deleteActivity({ channelId: MNL_CHANNEL, itemId: 999 }),
      // an item from another runsheet
      () => moveActivity({ channelId: MNL_CHANNEL, itemId: 50, direction: 'up' }),
      // a refused offline batch
      async () => {
        mockSession.mockResolvedValueOnce(viewerSession());
        return applyOfflineBatch({ channelId: MNL_CHANNEL, ops: [{ opId: 'z', kind: 'delete', itemId: 1 }] });
      },
    ];

    for (const run of cases) {
      const result = await run();
      expect(result.status === 'saved' || result.success === true).toBe(false);
    }

    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeDataCache.invalidatedTags).toEqual([]);
    expect(fakeDataCache.invalidatedPaths).toEqual([]);
    expect(fakeDataCache.entries.size).toBe(cached);
    expect(await audioOf(1)).toBe('<p>Mics on</p>');
  });

  it('invalidates once when a write reached Rock and then failed, because Rock may have applied it', async () => {
    await plan();
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async () => {
      throw new Error('Rock API error: 500 boom');
    };
    try {
      const thrown = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>x</p>' });
      expect(thrown.status).not.toBe('saved');
    } finally {
      fakeRock.patch = originalPatch;
    }

    expect(fakeDataCache.invalidatedTags).toEqual([planCacheTag(MNL_CHANNEL)]);
    expect(fakeDataCache.invalidatedPaths).toEqual([`/services/${MNL_CHANNEL}`, '/runsheet']);
    expect(fakeDataCache.entries.size).toBe(0);
  });

  it('keeps an offline op marker (the row ForeignKey patched after the save) out of the shared entry', async () => {
    await plan();

    const result = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [{ opId: 'marker-op-1', kind: 'add', clientId: 'c1', afterItemId: null, title: '<p>Marked</p>' }],
    });

    expect(result.success).toBe(true);
    expect(fakeRock.writes.some((w) => w.method === 'PATCH' && JSON.stringify(w.body).includes('marker-op-1'))).toBe(true);
    expect((await plan()).activities.some((a) => a.title === '<p>Marked</p>')).toBe(true);
    expect(fakeDataCache.contents()).not.toContain('marker-op-1');
  });

  it('still returns the saved result when invalidation itself fails', async () => {
    const cache = jest.requireMock<any>('next/cache');
    const spy = jest.spyOn(cache, 'revalidateTag').mockImplementation(() => {
      throw new Error('Invariant: static generation store missing');
    });

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>z</p>' });

    expect(result.status).toBe('saved');
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>z</p>');
    spy.mockRestore();
  });
});

describe('conflict detection never reads the shared cache', () => {
  it('reports a conflict against the live Rock value when the cached plan is stale', async () => {
    expect(await audioOf(1)).toBe('<p>Mics on</p>');
    // Another writer changed Rock directly; the cached plan still shows the old value.
    fakeRock.setValue(1, 'AUDIO', '<p>Changed elsewhere</p>');
    expect(await audioOf(1)).toBe('<p>Mics on</p>');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

    expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Changed elsewhere</p>' });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Changed elsewhere</p>');
  });

  it('keeps a row changed in Rock itself, and shows the change on the next read', async () => {
    const seen = (await plan()).activities.find((a) => a.id === 1)!;
    fakeRock.setValue(1, 'AUDIO', '<p>Changed elsewhere</p>');
    expect(await audioOf(1)).toBe('<p>Mics on</p>');

    expect(await deleteActivity({ channelId: MNL_CHANNEL, itemId: 1, baseFields: seen.fields })).toMatchObject({ status: 'failed', reason: 'conflict' });

    expect(fakeRock.dataWrites()).toEqual([]);
    expect(await audioOf(1)).toBe('<p>Changed elsewhere</p>');
    const now = (await plan()).activities.find((a) => a.id === 1)!;
    expect(await deleteActivity({ channelId: MNL_CHANNEL, itemId: 1, baseFields: now.fields })).toMatchObject({ status: 'saved' });
  });

  it('makes no read of the plan entry while saving', async () => {
    await plan();
    fakeDataCache.options.length = 0;
    const fills = fakeDataCache.fills;

    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mics off</p>' });
    await addActivity({ channelId: MNL_CHANNEL, title: '<p>New</p>' });

    expect(fakeDataCache.options).toEqual([]);
    expect(fakeDataCache.fills).toBe(fills);
  });
});

describe('what main added still respects the shared entry', () => {
  const KIDS_CHANNEL = 91;
  const kidsTeamSession = (claims: Record<string, string[]>) => {
    const base = editorSession('MNL');
    return { ...base, rolesMap: { viewer: ['7001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [], ...claims } };
  };

  beforeEach(() => {
    fakeRock.addChannel(KIDS_CHANNEL, 'MNL Kids // August 16, 2026 // 10AM');
    fakeRock.addItem(KIDS_CHANNEL, 60, 1, { ACTIVITYTITLE: '<p>Kids secret lesson</p>', DURATION: '10' }, 'Kids lesson');
  });

  it('refuses a same-campus person who is not on the Kids team, whatever a team member left in the cache', async () => {
    mockSession.mockResolvedValue(kidsTeamSession({ kidsTeamCampuses: ['MNL'] }));
    expect((await plan(KIDS_CHANNEL)).activities).toHaveLength(1);
    expect(fakeDataCache.entries.size).toBe(1);
    const readsBefore = fakeRock.reads.length;
    fakeDataCache.options.length = 0;

    mockSession.mockResolvedValue(kidsTeamSession({}));
    const refused = await getServicePlan(KIDS_CHANNEL);

    expect(refused).toMatchObject({ success: false });
    expect('plan' in refused).toBe(false);
    expect(JSON.stringify(refused)).not.toContain('Kids secret lesson');
    expect(fakeDataCache.options).toEqual([]);
    expect(fakeRock.reads.slice(readsBefore).some((url) => url === '/ContentChannelItems')).toBe(false);
    expect(mockNotes).not.toHaveBeenCalled();
  });

  it('serves a team member from the entry another team member filled, and the Kids plan never reaches the MNL channel entry', async () => {
    mockSession.mockResolvedValue(kidsTeamSession({ teamRunsheetCampuses: ['MNL'] }));
    await plan(KIDS_CHANNEL);
    const reads = itemReads();

    mockSession.mockResolvedValue(kidsTeamSession({ kidsTeamCampuses: ['MNL'] }));
    expect((await plan(KIDS_CHANNEL)).activities.map((a) => a.title)).toEqual(['<p>Kids secret lesson</p>']);

    expect(itemReads()).toBe(reads);
    expect(fakeDataCache.entries.size).toBe(1);
  });

  it('shows preacher notes edited after the entry was filled on the next read, with no purge, and never to a viewer', async () => {
    expect((await plan()).preacherNotes).toEqual(NOTES);
    const reads = itemReads();
    const edited = [...NOTES, { name: 'Second.pdf', path: 'BinaryFile/0b9c3f5e-0000-4000-8000-0000000000bb' }];
    // The notes routes write a channel attribute, not a runsheet item: they never touch the shared entry.
    mockNotes.mockResolvedValue(edited);

    expect((await plan()).preacherNotes).toEqual(edited);
    expect(itemReads()).toBe(reads);
    expect(fakeDataCache.invalidatedTags).toEqual([]);

    mockSession.mockResolvedValue(viewerSession());
    const viewerPlan = await plan();
    expect('preacherNotes' in viewerPlan).toBe(false);
    expect(JSON.stringify(viewerPlan)).not.toContain('Second.pdf');
    expect(fakeDataCache.contents()).not.toContain('Second.pdf');
  });

  it('builds key-role roster links per request from the live roster, not from the shared entry', async () => {
    const roster = (groupId: number) => ({
      success: true,
      rockManaged: true,
      linked: true,
      scheduleId: 565,
      isoDate: '2026-08-16',
      roles: [{ roleTitle: 'Roster: Service Director', groupId, locationIds: [475], people: [{ personId: 1, name: 'Dee Director' }] }],
    });
    mockRoster.mockResolvedValue(roster(19100));
    const first = await plan();
    const link = (p: Awaited<ReturnType<typeof plan>>) => p.keyRoles.find((r) => r.role === 'Service Director')?.rosterUrl;
    expect(link(first)).toContain('19100');
    expect(first.rosterUrl).toContain('rock-preview.favor.church');
    const reads = itemReads();

    mockRoster.mockResolvedValue(roster(19200));
    mockSession.mockResolvedValue(viewerSession());
    const second = await plan();

    expect(itemReads()).toBe(reads);
    expect(link(second)).toContain('19200');
    expect(link(second)).not.toContain('19100');
    expect(fakeDataCache.contents()).not.toContain('19100');
    expect(fakeDataCache.contents()).not.toContain('rock-preview.favor.church');
  });

  it('purges the entry when the write comes through the list-route item read added by PR 224', async () => {
    await plan();
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Via list route</p>' });

    expect(result.status).toBe('saved');
    expect(fakeRock.reads).not.toContain('/ContentChannelItems/1');
    expect(fakeDataCache.invalidatedTags).toEqual([planCacheTag(MNL_CHANNEL)]);
    expect(await audioOf(1)).toBe('<p>Via list route</p>');
  });
});
