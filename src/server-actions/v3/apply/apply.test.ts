import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import * as fieldLock from '@/lib/v3/fieldLock';
import type { ApplyChange, ApplyFit, ApplyOutcome, ApplySelection } from '@/lib/v3/apply/types';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { fakeDataCache } from '../plan/__fixtures__/fakeDataCache';
import { ATTRIBUTES, configureStore, editorSession, fakeRock, isItemRead, seedRunsheets, unconfigureStore, viewerSession } from '../plan/__fixtures__/fakeRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('../plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/internal/runsheetChannelList', () => ({
  fetchAllRunsheetChannels: jest.fn(async () => {
    const { fakeRock: rock } = jest.requireActual<any>('../plan/__fixtures__/fakeRock');
    return [...rock.channels.values()];
  }),
}));

import { deleteActivity } from '../plan/activities';
import { applyToTarget, listApplyTargets, readApplyTarget } from './index';

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const originals = { get: fakeRock.get, patch: fakeRock.patch, del: fakeRock.del };

const NINE = 42;
const FOUR = 43;
const ELEVEN = 44;
const KIDS = 45;
const NEXT_WEEK = 46;
const GROW = 47;
const TEMPLATE = 48;
const NEXT_GROW = 90;
const BNE = 77;
const DAY = 'August 16, 2026';
const ME = 505;
const PERSON_TOKEN = expect.stringMatching(/^person:[0-9a-f]{64}$/) as unknown as string;

const AUDIO: ApplyChange = { id: 'audio', kind: 'field', itemId: 1, field: 'AUDIO', before: '<p>Mics on</p>', after: '<p>Mics off</p>' };
const RENAME: ApplyChange = { id: 'rename', kind: 'field', itemId: 2, field: 'ACTIVITYTITLE', before: '<p>Worship</p>', after: '<p>Praise</p>' };
const DELETE: ApplyChange = { id: 'delete', kind: 'delete', itemId: 4, title: '<p>Offering</p>', siblingKey: 'sib-4' };
const ALL = [AUDIO, RENAME, DELETE];

/** The source as saved, and the two later services still holding what it held before. */
function seed() {
  seedRunsheets();
  fakeRock.addChannel(NINE, `MNL Service // ${DAY} // 9AM`);
  fakeRock.addChannel(FOUR, `MNL Service // ${DAY} // 4PM`);
  fakeRock.addChannel(ELEVEN, `MNL Service // ${DAY} // 11AM`);
  fakeRock.addChannel(KIDS, `MNL Kids // ${DAY} // 9AM`);
  fakeRock.addChannel(NEXT_WEEK, 'MNL Service // August 23, 2026 // 4PM');
  fakeRock.addChannel(GROW, `MNL Grow // ${DAY} // 7PM`);
  fakeRock.addChannel(TEMPLATE, `MNL // ${DAY} // Runsheet Master Template`);
  fakeRock.setValue(1, 'AUDIO', '<p>Mics off</p>');
  fakeRock.setValue(2, 'ACTIVITYTITLE', '<p>Praise</p>');
  fakeRock.items.get(2)!.Title = 'Praise';
  for (const [channelId, base] of [[FOUR, 100], [ELEVEN, 200]]) {
    fakeRock.addItem(channelId, base + 1, 1, { ACTIVITYTITLE: '<p>Welcome</p>', DURATION: '5', AUDIO: '<p>Mics on</p>', SIBLINGKEY: 'sib-1' }, 'Welcome');
    fakeRock.addItem(channelId, base + 2, 2, { ACTIVITYTITLE: '<p>Worship</p>', DURATION: '20' }, 'Worship');
    fakeRock.addItem(channelId, base + 4, 3, { ACTIVITYTITLE: '<p>Offering</p>', DURATION: '4', SONGITEMID: '77', PLATFORM: 'Sam Giver', DESCRIPTION: '<p>Buckets</p>', SIBLINGKEY: 'sib-4' }, 'Offering');
    fakeRock.addItem(channelId, base + 3, 4, { ACTIVITYTITLE: '<p>Sermon</p>', DURATION: '35' }, 'Sermon');
  }
}

let store: ReturnType<typeof configureStore>;
let presence: Array<{ channel: number; person: number; name: string; item: number }>;

function useStore(options?: Parameters<typeof configureStore>[0]) {
  store = configureStore(options);
  const storeFetch = global.fetch;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes('presence')) return storeFetch(url, init);
    const now = new Date();
    const rows = presence.map((p) => ({
      channel_id: p.channel, person_id: p.person, display_name: p.name, mode: 'editing', editing_item_id: p.item,
      last_heartbeat_at: now.toISOString(), expires_at: new Date(now.getTime() + 45_000).toISOString(),
    })).filter((p) => String(url).includes(`channel_id=eq.${p.channel_id}`));
    return { ok: true, status: 200, text: async () => JSON.stringify(rows) } as Response;
  }) as typeof fetch;
}

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seed();
  presence = [];
  useStore();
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

async function read(changes: ApplyChange[] = ALL, target = FOUR): Promise<ApplyFit[]> {
  const result = await readApplyTarget({ sourceChannelId: NINE, targetChannelId: target, changes });
  if (!result.success) throw new Error(result.error);
  return result.fits;
}

/** What the sheet sends back for every change it could write. */
function selectionOf(fits: ApplyFit[]): ApplySelection[] {
  return fits.flatMap((fit) => ('seen' in fit ? [{ id: fit.id, targetItemId: fit.targetItemId, seen: fit.seen }] : []));
}

async function apply(selected: ApplySelection[], changes: ApplyChange[] = ALL, target = FOUR): Promise<ApplyOutcome[]> {
  const result = await applyToTarget({ sourceChannelId: NINE, targetChannelId: target, changes, selected });
  if (!result.success) throw new Error(result.error);
  return result.outcomes;
}

async function sheet(changes: ApplyChange[] = ALL, target = FOUR) {
  return selectionOf(await read(changes, target));
}

const entries = () => store.appended.flatMap((body) => body.p_entries);

describe('listApplyTargets', () => {
  const list = async (source = NINE) => listApplyTargets(source);

  it('returns the other services of the campus and date in time order', async () => {
    expect(await list()).toEqual({
      success: true,
      targets: [
        { channelId: ELEVEN, name: `MNL Service // ${DAY} // 11AM`, time: '11AM' },
        { channelId: FOUR, name: `MNL Service // ${DAY} // 4PM`, time: '4PM' },
      ],
    });
  });

  it('gives a person only the services they may edit', async () => {
    const session = editorSession('MNL');
    session.access.kidsTeamCampuses = ['MNL'];
    mockSession.mockResolvedValue(session);
    const result = await list();
    expect(result.success && result.targets.map((t) => t.channelId)).toEqual([KIDS, ELEVEN, FOUR]);
  });

  it.each([['a Grow runsheet', GROW], ['a template', TEMPLATE]])('offers nothing from %s', async (_label, source) => {
    // A second Grow runsheet of the course, which the shared sibling rules would otherwise pair.
    fakeRock.addChannel(90, 'MNL Grow // August 23, 2026 // 7PM');
    const session = editorSession('MNL');
    session.access.growTeamCampuses = ['MNL'];
    mockSession.mockResolvedValue(session);
    expect(await list(source)).toEqual({ success: true, targets: [] });
  });

  it('judges a listed service again by its live name', async () => {
    const { fetchAllRunsheetChannels } = jest.requireMock<any>('@/server-actions/v3/internal/runsheetChannelList');
    const stale = [...fakeRock.channels.values()].map((c) => (c.Id === NEXT_WEEK ? { ...c, Name: `MNL Service // ${DAY} // 6PM` } : c));
    fetchAllRunsheetChannels.mockResolvedValueOnce(stale);
    const result = await list();
    expect(result.success && result.targets.map((t) => t.channelId)).toEqual([ELEVEN, FOUR]);
  });

  it('marks the list when a service could not be read', async () => {
    expect(await list()).not.toHaveProperty('incomplete');
    fakeRock.get = jest.fn(async (url: string, ...rest: any[]) => {
      if (url === `/ContentChannels/${FOUR}`) throw new Error('Rock API error: 500');
      return (originals.get as any)(url, ...rest);
    }) as any;
    const result = await list();
    expect(result).toMatchObject({ success: true, incomplete: true });
    expect(result.success && result.targets.map((t) => t.channelId)).toEqual([ELEVEN]);
  });

  it.each([['a viewer', viewerSession()], ['another campus', editorSession('BNE')]])('refuses %s', async (_label, session) => {
    mockSession.mockResolvedValue(session);
    expect(await list()).toMatchObject({ success: false });
  });
});

describe('a crafted target writes nothing', () => {
  const selected = [{ id: 'audio', targetItemId: 101, seen: '<p>Mics on</p>' }];
  it.each([
    ['a service this caller cannot edit', NINE, KIDS],
    ['another campus', NINE, BNE],
    ['another day', NINE, NEXT_WEEK],
    ['a Grow runsheet', NINE, GROW],
    ['a template', NINE, TEMPLATE],
    ['the source itself', NINE, NINE],
    ['a source this caller cannot edit', KIDS, FOUR],
  ])('%s', async (_label, sourceChannelId, targetChannelId) => {
    const input = { sourceChannelId, targetChannelId, changes: [AUDIO] };
    const refused = { success: false, error: 'You cannot apply changes to this service.' };
    expect(await readApplyTarget(input)).toEqual(refused);
    expect(await applyToTarget({ ...input, selected })).toEqual(refused);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  it.each([
    ['a service to a Grow runsheet of the same date', NINE, GROW],
    ['one Grow runsheet to another of its course', GROW, NEXT_GROW],
  ])('%s, by the Grow rule, for a caller who may edit both', async (_label, sourceChannelId, targetChannelId) => {
    fakeRock.addChannel(NEXT_GROW, 'MNL Grow // August 23, 2026 // 7PM');
    const welcome = { ACTIVITYTITLE: '<p>Welcome</p>', SIBLINGKEY: 'sib-1' };
    if (sourceChannelId === GROW) fakeRock.addItem(GROW, 106, 1, { ...welcome, AUDIO: '<p>Mics off</p>' }, 'Welcome');
    fakeRock.addItem(targetChannelId, 105, 1, { ...welcome, AUDIO: '<p>Mics on</p>' }, 'Welcome');
    const session = editorSession('MNL');
    session.access.growTeamCampuses = ['MNL'];
    mockSession.mockResolvedValue(session);
    expect(await requireV3ChannelEditAccess(sourceChannelId)).toMatchObject({ allowed: true });
    expect(await requireV3ChannelEditAccess(targetChannelId)).toMatchObject({ allowed: true });

    const change: ApplyChange = { ...AUDIO, itemId: sourceChannelId === GROW ? 106 : 1 };
    const input = { sourceChannelId, targetChannelId, changes: [change] };
    const refused = { success: false, error: 'You cannot apply changes to this service.' };
    expect(await readApplyTarget(input)).toEqual(refused);
    expect(await applyToTarget({ ...input, selected: [{ id: 'audio', targetItemId: 105, seen: '<p>Mics on</p>' }] })).toEqual(refused);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  it('refuses a viewer', async () => {
    mockSession.mockResolvedValue(viewerSession());
    const input = { sourceChannelId: NINE, targetChannelId: FOUR, changes: [AUDIO] };
    expect(await readApplyTarget(input)).toMatchObject({ success: false });
    expect(await applyToTarget({ ...input, selected })).toMatchObject({ success: false });
    expect(fakeRock.writes).toEqual([]);
  });

  const pick = { id: 'audio', targetItemId: 101, seen: '<p>Mics on</p>' };
  const twice = (field: string, id: string): ApplyChange => ({ id, kind: 'field', itemId: 3, field, before: '35', after: '40' });
  it.each([
    ['a selection that names no listed change', [AUDIO], [{ ...pick, id: 'other' }]],
    ['one change id twice', [AUDIO, { ...RENAME, id: 'audio' }], [pick]],
    ['one field twice under two spellings', [twice('duration', 'a'), twice('DURATION', 'b')], [{ ...pick, id: 'a' }]],
    ['one selection twice', [AUDIO], [pick, pick]],
    ['more changes than one call takes', Array.from({ length: 201 }, (_, i) => ({ ...AUDIO, id: String(i), itemId: i + 1 })), [{ ...pick, id: '0' }]],
  ])('refuses %s', async (_label, changes, selected) => {
    const result = await applyToTarget({ sourceChannelId: NINE, targetChannelId: FOUR, changes, selected });
    expect(result).toEqual({ success: false, error: 'Invalid changes.' });
    expect(fakeRock.writes).toEqual([]);
  });
});

describe('readApplyTarget', () => {
  it('reads each change as ready, writing and backfilling nothing', async () => {
    expect(await read()).toEqual([
      { id: 'audio', fit: 'ready', targetItemId: 101, seen: '<p>Mics on</p>' },
      { id: 'rename', fit: 'ready', targetItemId: 102, seen: '<p>Worship</p>' },
      { id: 'delete', fit: 'ready', targetItemId: 104, seen: expect.stringMatching(/^[0-9a-f]{64}$/) },
    ]);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  it('reads same, replace with the live value, Blank and missing', async () => {
    fakeRock.setValue(101, 'AUDIO', '<p>Mics off</p>');
    fakeRock.setValue(201, 'AUDIO', '<p>Handheld</p>');
    expect((await read([AUDIO]))[0]).toMatchObject({ fit: 'same' });
    expect((await read([AUDIO], ELEVEN))[0]).toMatchObject({ fit: 'replace', seen: '<p>Handheld</p>', current: 'Handheld' });
    fakeRock.setValue(101, 'AUDIO', '');
    expect((await read([AUDIO]))[0]).toMatchObject({ fit: 'replace', current: 'Blank' });
    fakeRock.items.delete(101);
    expect(await read([AUDIO])).toEqual([{ id: 'audio', fit: 'missing' }]);
  });

  it('reads a title that is twice in the target as missing', async () => {
    fakeRock.addItem(FOUR, 105, 5, { ACTIVITYTITLE: '<p>Worship</p>' }, 'Worship');
    expect(await read([RENAME])).toEqual([{ id: 'rename', fit: 'missing' }]);
  });

  it.each([
    ['resolves', 'Sam Speaker'],
    ['does not resolve', 'Unknown person'],
  ])('never shows a stored person key that %s, and still writes over it', async (label, shown) => {
    const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    fakeRock.setValue(101, 'PLATFORM', guid);
    if (label === 'resolves') {
      fakeRock.get = async (url, params) =>
        url === '/AttributeValues' && String(params?.$filter).startsWith('Value eq')
          ? [{ Value: guid, PersistedTextValue: 'Sam Speaker' }]
          : originals.get(url, params);
    }
    const change: ApplyChange = { id: 'who', kind: 'field', itemId: 1, field: 'PLATFORM', before: 'Jo', after: 'Alex' };
    const [fit] = await read([change]);
    expect(fit).toEqual({ id: 'who', fit: 'replace', targetItemId: 101, seen: PERSON_TOKEN, current: shown });
    expect(await apply(selectionOf([fit]), [change])).toEqual([{ id: 'who', status: 'saved' }]);
    expect(fakeRock.value(101, 'PLATFORM')).toBe('Alex');
  });

  it('names the person, not the key, when a person cell changes during the save', async () => {
    const change: ApplyChange = { id: 'who', kind: 'field', itemId: 1, field: 'PLATFORM', before: '', after: 'Alex' };
    const selected = await sheet([change]);
    const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    fakeRock.get = async (url, params) => {
      if (isItemRead(url, params, 101)) fakeRock.setValue(101, 'PLATFORM', guid);
      return originals.get(url, params);
    };
    expect(await apply(selected, [change])).toMatchObject([{ status: 'left', current: 'Unknown person' }]);
  });

  it('shows names for a person cell stored as keys', async () => {
    const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    fakeRock.setValue(101, 'PLATFORM', guid, 'Sam Speaker');
    const change: ApplyChange = { id: 'who', kind: 'field', itemId: 1, field: 'PLATFORM', before: 'Jo', after: 'Alex' };
    const [fit] = await read([change]);
    expect(fit).toEqual({ id: 'who', fit: 'replace', targetItemId: 101, seen: PERSON_TOKEN, current: 'Sam Speaker' });
    expect(await apply(selectionOf([fit]), [change])).toEqual([{ id: 'who', status: 'saved' }]);
    expect(fakeRock.value(101, 'PLATFORM')).toBe('Alex');
  });

  const FIRST = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const SECOND = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
  const WHO: ApplyChange = { id: 'who', kind: 'field', itemId: 1, field: 'PLATFORM', before: 'Jo', after: 'Alex' };
  const keptAsTheirs = (current: string) => [
    { id: 'who', status: 'left', reason: 'This changed in 4PM since you looked. Not applied.', current },
  ];

  it.each([
    ['another key, neither with a name', FIRST, undefined, 'Unknown person'],
    ['another key with the same name', FIRST, 'Sam Speaker', 'Sam Speaker'],
    ['a key, from text of the same name', 'Sam Speaker', 'Sam Speaker', 'Sam Speaker'],
  ])('leaves a person cell that now holds %s', async (_label, first, name, shown) => {
    fakeRock.setValue(101, 'PLATFORM', first, name);
    const fits = await read([WHO]);
    fakeRock.setValue(101, 'PLATFORM', SECOND, name);
    const outcomes = await apply(selectionOf(fits), [WHO]);
    expect(outcomes).toEqual(keptAsTheirs(shown));
    expect(fakeRock.value(101, 'PLATFORM')).toBe(SECOND);
    expect(fakeRock.writes).toEqual([]);
    expect(JSON.stringify([fits, outcomes])).not.toMatch(new RegExp(`${FIRST}|${SECOND}`));
  });

  it('keeps comparing the text of a person cell stored as text', async () => {
    fakeRock.setValue(101, 'PLATFORM', 'Jo Leader');
    const fits = await read([WHO]);
    expect(fits).toEqual([{ id: 'who', fit: 'replace', targetItemId: 101, seen: 'Jo Leader', current: 'Jo Leader' }]);
    fakeRock.setValue(101, 'PLATFORM', 'Max Leader');
    expect(await apply(selectionOf(fits), [WHO])).toEqual(keptAsTheirs('Max Leader'));
    expect(fakeRock.writes).toEqual([]);
    expect(await apply(await sheet([WHO]), [WHO])).toEqual([{ id: 'who', status: 'saved' }]);
    expect(fakeRock.value(101, 'PLATFORM')).toBe('Alex');
  });

  it('tells a cell holding two keys apart by both, and writes it when unchanged', async () => {
    fakeRock.setValue(101, 'PLATFORM', `${FIRST},${SECOND}`);
    const fits = await read([WHO]);
    expect(fits).toEqual([expect.objectContaining({ seen: PERSON_TOKEN, current: 'Unknown person,Unknown person' })]);
    fakeRock.setValue(101, 'PLATFORM', `${SECOND},${FIRST}`);
    expect(await apply(selectionOf(fits), [WHO])).toEqual(keptAsTheirs('Unknown person,Unknown person'));
    expect(fakeRock.writes).toEqual([]);
    expect(await apply(await sheet([WHO]), [WHO])).toEqual([{ id: 'who', status: 'saved' }]);
    expect(fakeRock.value(101, 'PLATFORM')).toBe('Alex');
  });

  it.each([
    ['another key', FIRST],
    ['text', 'Sam Speaker'],
  ])('leaves a person cell that changes from %s to a key of the same name during the save', async (_label, first) => {
    fakeRock.setValue(101, 'PLATFORM', first, 'Sam Speaker');
    const fits = await read([WHO]);
    let itemReads = 0;
    fakeRock.get = async (url, params) => {
      // The save reads the item by itself, after the apply has compared what the channel listed.
      if (isItemRead(url, params, 101)) {
        itemReads += 1;
        fakeRock.setValue(101, 'PLATFORM', SECOND, 'Sam Speaker');
      }
      return originals.get(url, params);
    };
    const outcomes = await apply(selectionOf(fits), [WHO]);
    expect(itemReads).toBeGreaterThan(0);
    expect(outcomes).toEqual(keptAsTheirs('Sam Speaker'));
    expect(fakeRock.value(101, 'PLATFORM')).toBe(SECOND);
    expect(fakeRock.writes).toEqual([]);
    expect(JSON.stringify([fits, outcomes])).not.toMatch(new RegExp(`${FIRST}|${SECOND}`));
  });

  it.each([
    ['the sibling key', 'SIBLINGKEY', 'sib-9'],
    ['preacher notes', 'PreacherNotes', 'x'],
    ['an unknown key', 'NOPE', 'x'],
    ['unsanitised markup', 'AUDIO', '<script>x</script>'],
    ['a duration that is not one', 'DURATION', 'soon'],
  ])('refuses %s, on the read and on the write', async (_label, field, after) => {
    const change: ApplyChange = { id: 'bad', kind: 'field', itemId: 1, field, before: '', after };
    const [fit] = await read([change]);
    expect(fit).toMatchObject({ fit: 'refused' });
    // What the target holds now, so only the refusal can stop the write.
    const seen = { AUDIO: '<p>Mics on</p>', DURATION: '5' }[field] ?? '';
    expect(await apply([{ id: 'bad', targetItemId: 101, seen }], [change])).toEqual([
      { id: 'bad', status: 'left', reason: (fit as { reason: string }).reason },
    ]);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  it('refuses preacher notes the target has, on the read and on the write, without returning them', async () => {
    const length = ATTRIBUTES.length;
    try {
      ATTRIBUTES.push({ Id: 7999, Key: 'PreacherNotes', Name: 'Preacher Notes', FieldTypeId: 1 });
      fakeRock.setValue(101, 'PreacherNotes', 'private');
      const change: ApplyChange = { id: 'notes', kind: 'field', itemId: 1, field: 'PreacherNotes', before: '', after: 'x' };
      const reason = 'This field cannot be applied to this service.';
      const fits = await read([change]);
      expect(fits).toEqual([{ id: 'notes', fit: 'refused', reason }]);
      // What the target holds now, so only the refusal can stop the write.
      const outcomes = await apply([{ id: 'notes', targetItemId: 101, seen: 'private' }], [change]);
      expect(outcomes).toEqual([{ id: 'notes', status: 'left', reason }]);
      expect(JSON.stringify([fits, outcomes])).not.toContain('private');
      expect(fakeRock.value(101, 'PreacherNotes')).toBe('private');
      expect(fakeRock.writes).toEqual([]);
      expect(store.appended).toEqual([]);
    } finally {
      ATTRIBUTES.length = length;
    }
  });

  it('does not delete for an activity the source still has', async () => {
    const change: ApplyChange = { id: 'live', kind: 'delete', itemId: 1, title: '<p>Welcome</p>', siblingKey: 'sib-1' };
    const [sheetFit] = await read([DELETE]);
    expect((await read([change]))[0]).toMatchObject({ fit: 'refused' });
    const seen = (sheetFit as { seen: string }).seen;
    expect(await apply([{ id: 'live', targetItemId: 101, seen }], [change])).toMatchObject([{ status: 'left', reason: 'This activity has not been deleted.' }]);
    expect(fakeRock.items.has(101)).toBe(true);
  });
});

describe('applyToTarget', () => {
  it('writes only the changed fields, deletes, and records each change under this person', async () => {
    expect(await apply(await sheet())).toEqual([
      { id: 'audio', status: 'saved' },
      { id: 'rename', status: 'saved' },
      { id: 'delete', status: 'saved' },
    ]);
    expect(fakeRock.value(101, 'AUDIO')).toBe('<p>Mics off</p>');
    expect(fakeRock.value(102, 'ACTIVITYTITLE')).toBe('<p>Praise</p>');
    expect(fakeRock.items.get(102)!.Title).toBe('Praise');
    expect(fakeRock.value(102, 'DURATION')).toBe('20');
    expect(fakeRock.items.has(104)).toBe(false);
    expect(fakeRock.value(101, 'SIBLINGKEY')).toBe('sib-1');
    expect(fakeRock.value(102, 'SIBLINGKEY')).toBeUndefined();
    // Item 1's title and attribute, item 101's audio, and the delete.
    expect(fakeRock.dataWrites().map((w) => w.method)).toEqual(['DELETE', 'PATCH', 'PATCH', 'PATCH']);
    expect(store.appended.map((body) => [body.p_channel_id, body.p_actor_person_id])).toEqual(Array(4).fill([FOUR, ME]));
    expect(entries().map((e) => [e.field_key, e.item_id])).toEqual([['apply-point', null], ['activity', 104], ['apply-delete', 104], ['AUDIO', 101], ['ACTIVITYTITLE', 102]]);
  });

  it('links only the activities it deleted to its apply-point, and no hand delete', async () => {
    fakeRock.addItem(FOUR, 105, 5, { ACTIVITYTITLE: '<p>Notices</p>', DURATION: '3' }, 'Notices');
    const notices: ApplyChange = { id: 'notices', kind: 'delete', itemId: 5, title: '<p>Notices</p>' };
    const changes = [DELETE, notices];
    const selected = await sheet(changes);
    // An earlier save, so that the point's revision is not the first one.
    store.appended.push({ p_channel_id: FOUR, p_entries: [] });
    presence = [{ channel: FOUR, person: 900, name: 'Bea Cruz', item: 105 }];
    expect(await apply(selected, changes)).toMatchObject([{ id: 'delete', status: 'saved' }, { id: 'notices', status: 'left' }]);

    const [, point, deletion] = store.appended;
    expect(point.p_snapshot.activities.map((a: { itemId: number }) => a.itemId)).toEqual([104, 105]);
    // One append, so both entries share the delete's revision, and one summary, so it reads once.
    expect(deletion.p_entries).toMatchObject([
      { field_key: 'activity', item_id: 104, after_value: null, summary: 'Deleted activity "Offering"' },
      { field_key: 'apply-delete', item_id: 104, before_value: null, after_value: '2', summary: 'Deleted activity "Offering"' },
    ]);
    expect(store.appended).toHaveLength(3);

    presence = [];
    expect(await deleteActivity({ channelId: FOUR, itemId: 105 })).toMatchObject({ status: 'saved' });
    expect(store.appended[3].p_entries).toEqual([
      { item_id: 105, field_key: 'activity', before_value: 'Notices', after_value: null, summary: 'Deleted activity "Notices"' },
    ]);
  });

  it('records the way back first, with everything about each activity to be deleted', async () => {
    await apply(await sheet());
    const [point] = store.appended;
    expect(point.p_entries).toEqual([expect.objectContaining({ field_key: 'apply-point', item_id: null, summary: 'Before changes from 9AM' })]);
    expect(point.p_snapshot_summary).toBe('Before changes from 9AM');
    expect(point.p_snapshot).toEqual({
      activities: [{
        itemId: 104,
        title: '<p>Offering</p>',
        durationMinutes: 4,
        songItemId: 77,
        attributeValues: { ACTIVITYTITLE: '<p>Offering</p>', PLATFORM: 'Sam Giver', DESCRIPTION: '<p>Buckets</p>', SIBLINGKEY: 'sib-4' },
        afterItemId: 102,
        position: 2,
      }],
    });
  });

  it('records one way back listing both activities deleted in a call, before the first delete', async () => {
    const notices: ApplyChange = { id: 'notices', kind: 'delete', itemId: 5, title: '<p>Notices</p>', siblingKey: 'sib-5' };
    fakeRock.addItem(FOUR, 105, 5, { ACTIVITYTITLE: '<p>Notices</p>', DURATION: '2', SIBLINGKEY: 'sib-5' }, 'Notices');
    const changes = [DELETE, notices];
    const points = () =>
      store.appended
        .filter((body) => body.p_entries.some((e: { field_key: string }) => e.field_key === 'apply-point'))
        .map((body) => body.p_snapshot.activities.map((a: { itemId: number }) => a.itemId));
    const selected = await sheet(changes);
    const atEachDelete: unknown[] = [];
    fakeRock.del = async (url) => {
      atEachDelete.push(points());
      await originals.del(url);
    };
    expect(await apply(selected, changes)).toEqual([{ id: 'delete', status: 'saved' }, { id: 'notices', status: 'saved' }]);
    expect(atEachDelete).toEqual([[[104, 105]], [[104, 105]]]);
    expect(points()).toEqual([[104, 105]]);
  });

  it('carries on after a change that throws, and leaves only that one', async () => {
    const selected = await sheet();
    let reads = 0;
    fakeRock.get = async (url, params) => {
      // The second read of the target is the delete's own, under its locks. Deletes go first.
      if (url === '/ContentChannelItems' && params?.$filter === `ContentChannelId eq ${FOUR}` && params.$top && ++reads === 2) {
        throw new Error('Rock is down');
      }
      return originals.get(url, params);
    };
    expect(await apply(selected)).toEqual([
      { id: 'audio', status: 'saved' },
      { id: 'rename', status: 'saved' },
      { id: 'delete', status: 'left', reason: 'Could not apply this in 4PM. Try again.' },
    ]);
    expect(fakeRock.value(101, 'AUDIO')).toBe('<p>Mics off</p>');
    expect(fakeRock.value(102, 'ACTIVITYTITLE')).toBe('<p>Praise</p>');
    expect(fakeRock.items.has(104)).toBe(true);
  });

  it('writes a duration and a song', async () => {
    const changes: ApplyChange[] = [
      { id: 'len', kind: 'field', itemId: 3, field: 'duration', before: '35', after: '40' },
      { id: 'song', kind: 'field', itemId: 3, field: 'SONGITEMID', before: '', after: '12' },
    ];
    expect(await apply(await sheet(changes), changes)).toEqual([{ id: 'len', status: 'saved' }, { id: 'song', status: 'saved' }]);
    expect(fakeRock.value(103, 'DURATION')).toBe('40');
    expect(fakeRock.value(103, 'SONGITEMID')).toBe('12');
  });

  it('records no revision when nothing would write', async () => {
    const selected = await sheet([AUDIO, RENAME]);
    fakeRock.setValue(101, 'AUDIO', '<p>Mics off</p>');
    fakeRock.setValue(102, 'ACTIVITYTITLE', '<p>Band</p>');
    expect(await apply(selected, [AUDIO, { ...RENAME }])).toEqual([
      { id: 'audio', status: 'same' },
      { id: 'rename', status: 'left', reason: 'No matching activity in 4PM.' },
    ]);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  it('leaves a value that changed since the sheet read it, and says what it is now', async () => {
    const selected = await sheet([AUDIO]);
    fakeRock.setValue(101, 'AUDIO', '<p>Lapel</p>');
    expect(await apply(selected, [AUDIO])).toEqual([
      { id: 'audio', status: 'left', reason: 'This changed in 4PM since you looked. Not applied.', current: 'Lapel' },
    ]);
    expect(fakeRock.value(101, 'AUDIO')).toBe('<p>Lapel</p>');
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  it('passes the value the sheet showed to the save, which catches a change made after the first read', async () => {
    const selected = await sheet([AUDIO]);
    // Another editor saves between the apply's read and the save's own read of the item.
    fakeRock.get = async (url, params) => {
      if (isItemRead(url, params, 101)) fakeRock.setValue(101, 'AUDIO', '<p>Lapel</p>');
      return originals.get(url, params);
    };
    expect(await apply(selected, [AUDIO])).toMatchObject([{ status: 'left', current: 'Lapel' }]);
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('writes a replacement the sheet showed', async () => {
    fakeRock.setValue(101, 'AUDIO', '<p>Lapel</p>');
    expect(await apply(await sheet([AUDIO]), [AUDIO])).toEqual([{ id: 'audio', status: 'saved' }]);
    expect(fakeRock.value(101, 'AUDIO')).toBe('<p>Mics off</p>');
  });

  it('leaves a change whose matching activity is no longer the one the sheet showed', async () => {
    expect(await apply([{ id: 'audio', targetItemId: 103, seen: '<p>Mics on</p>' }], [AUDIO])).toMatchObject([
      { status: 'left', reason: 'The matching activity in 4PM changed. Not applied.' },
    ]);
    expect(fakeRock.writes).toEqual([]);
  });

  it('still finds a row for what is left after its rename was saved', async () => {
    const detail: ApplyChange = { id: 'detail', kind: 'field', itemId: 2, field: 'DESCRIPTION', before: '', after: '<p>Two songs</p>' };
    const changes = [RENAME, detail];
    const selected = await sheet(changes);
    expect(await apply(selected.slice(0, 1), changes)).toEqual([{ id: 'rename', status: 'saved' }]);
    expect(await apply(selected.slice(1), changes)).toEqual([{ id: 'detail', status: 'saved' }]);
    expect(fakeRock.value(102, 'DESCRIPTION')).toBe('<p>Two songs</p>');
  });

  it('reads a renamed activity again after an apply whose answer was lost, and writes what is left', async () => {
    const detail: ApplyChange = { id: 'detail', kind: 'field', itemId: 2, field: 'DESCRIPTION', before: '', after: '<p>Two songs</p>' };
    const changes = [RENAME, detail];
    // The rename lands and the sheet never hears, so it reads the target afresh.
    await apply((await sheet(changes)).slice(0, 1), changes);
    const fits = await read(changes);
    expect(fits).toEqual([
      { id: 'rename', fit: 'same', targetItemId: 102, seen: '<p>Praise</p>' },
      { id: 'detail', fit: 'ready', targetItemId: 102, seen: '' },
    ]);
    expect(await apply(selectionOf(fits), changes)).toEqual([{ id: 'rename', status: 'same' }, { id: 'detail', status: 'saved' }]);
    expect(fakeRock.value(102, 'DESCRIPTION')).toBe('<p>Two songs</p>');
  });

  it('does not write the edits of an activity it is deleting', async () => {
    const edit: ApplyChange = { id: 'last', kind: 'field', itemId: 4, field: 'AUDIO', before: '', after: '<p>Off</p>' };
    expect(await apply(await sheet([edit, DELETE]), [edit, DELETE])).toEqual([
      { id: 'last', status: 'left', reason: 'This activity is being deleted, so it was not edited.' },
      { id: 'delete', status: 'saved' },
    ]);
    expect(fakeRock.dataWrites().map((w) => w.method)).toEqual(['DELETE']);
  });

  it('does not write the edits of an activity whose delete was left', async () => {
    const edit: ApplyChange = { id: 'last', kind: 'field', itemId: 4, field: 'AUDIO', before: '', after: '<p>Off</p>' };
    const selected = await sheet([edit, DELETE]);
    fakeRock.setValue(104, 'DESCRIPTION', '<p>Envelopes</p>');
    expect((await apply(selected, [edit, DELETE])).map((o) => o.status)).toEqual(['left', 'left']);
    expect(fakeRock.writes).toEqual([]);
  });

  it('answers same for a delete sent again, without touching another activity of that title', async () => {
    fakeRock.addItem(FOUR, 105, 5, { ACTIVITYTITLE: '<p>Offering</p>' }, 'Offering');
    const selected = await sheet([DELETE]);
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'saved' }]);
    fakeRock.writes = [];
    const recorded = store.appended.length;
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'same' }]);
    expect(fakeRock.items.has(105)).toBe(true);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toHaveLength(recorded);
  });

  it('does not answer same for a delete whose activity was deleted and put back', async () => {
    const selected = await sheet([DELETE]);
    fakeRock.items.delete(104);
    fakeRock.addItem(FOUR, 105, 3, { ACTIVITYTITLE: '<p>Offering</p>', DURATION: '4', SONGITEMID: '77', PLATFORM: 'Sam Giver', DESCRIPTION: '<p>Buckets</p>', SIBLINGKEY: 'sib-4' }, 'Offering');
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'left', reason: 'The matching activity in 4PM changed. Not applied.' }]);
    expect(fakeRock.items.has(105)).toBe(true);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  const TWIN = { ACTIVITYTITLE: '<p>Offering</p>', DURATION: '4', SONGITEMID: '77', PLATFORM: 'Sam Giver', DESCRIPTION: '<p>Buckets</p>' };

  it('answers same for a resent delete while an identical activity that was there all along stays', async () => {
    fakeRock.addItem(FOUR, 105, 5, TWIN, 'Offering');
    const selected = await sheet([DELETE]);
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'saved' }]);
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'same' }]);
    expect(fakeRock.items.has(105)).toBe(true);
  });

  it('still sees a delete that was put back when an identical activity was there too', async () => {
    fakeRock.addItem(FOUR, 105, 5, TWIN, 'Offering');
    const selected = await sheet([DELETE]);
    fakeRock.items.delete(104);
    fakeRock.addItem(FOUR, 106, 3, { ...TWIN, SIBLINGKEY: 'sib-4' }, 'Offering');
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'left', reason: 'The matching activity in 4PM changed. Not applied.' }]);
    expect(fakeRock.writes).toEqual([]);
  });

  it('takes a delete seen that names many identical activities', async () => {
    for (let id = 300; id < 340; id++) fakeRock.addItem(FOUR, id, id, TWIN, 'Offering');
    const selected = await sheet([DELETE]);
    expect(selected[0].seen.split(',')).toHaveLength(40);
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'saved' }]);
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'same' }]);
  });

  it.each(['0x6a', ' 106', '106~junk', 'junk,106', '106,', '1.06e2'])('excuses no activity put back for a malformed list of identical ones: %j', async (list) => {
    const [selection] = await sheet([DELETE]);
    fakeRock.items.delete(104);
    fakeRock.addItem(FOUR, 106, 3, { ...TWIN, SIBLINGKEY: 'sib-4' }, 'Offering');
    expect(await apply([{ ...selection, seen: `${selection.seen}~${list}` }], [DELETE])).toEqual([
      { id: 'delete', status: 'left', reason: 'The matching activity in 4PM changed. Not applied.' },
    ]);
  });

  it.each([
    ['the store is not configured', () => unconfigureStore()],
    ['the way back cannot be recorded', () => useStore({ failAppend: true })],
  ])('writes nothing when %s', async (_label, breakStore) => {
    const selected = await sheet();
    breakStore();
    const outcomes = await apply(selected);
    expect(outcomes.map((o) => o.status === 'left' && o.reason)).toEqual(Array(3).fill('Could not save a way back, so nothing was changed in 4PM.'));
    expect(fakeRock.writes).toEqual([]);
  });

  it.each([
    ['redacts', () => {
      ATTRIBUTES.push({ Id: 7999, Key: 'PreacherNotes', Name: 'Preacher Notes', FieldTypeId: 1 });
      fakeRock.setValue(104, 'PreacherNotes', 'private');
    }],
    ['cuts', () => fakeRock.setValue(104, 'DESCRIPTION', 'x'.repeat(10_001))],
  ])('does not delete an activity whose snapshot the store %s', async (_label, spoil) => {
    const length = ATTRIBUTES.length;
    try {
      spoil();
      const outcomes = await apply(await sheet());
      expect(outcomes.map((o) => o.status)).toEqual(['saved', 'saved', 'left']);
      expect(fakeRock.items.has(104)).toBe(true);
      expect(store.appended[0].p_snapshot).toEqual({ activities: [] });
      expect(store.appended[0].p_snapshot_summary).toBe('Before changes from 9AM');
    } finally {
      ATTRIBUTES.length = length;
    }
  });
});

describe('a co-editor', () => {
  it('keeps a field they hold the lock of', async () => {
    const selected = await sheet([AUDIO]);
    const lock = await acquireFieldLock(FOUR, 101, 'AUDIO');
    try {
      expect(await apply(selected, [AUDIO])).toEqual([{ id: 'audio', status: 'left', reason: 'Someone is editing this in 4PM. Not applied.' }]);
      expect(fakeRock.writes).toEqual([]);
      expect(store.appended).toEqual([]);
    } finally {
      await lock!();
    }
  });

  it('keeps an activity they are in, by name', async () => {
    const selected = await sheet();
    presence = [101, 104].map((item, i) => ({ channel: FOUR, person: 900 + i, name: 'Bea Cruz', item }));
    const outcomes = await apply(selected);
    const held = { status: 'left', reason: 'Bea Cruz is editing this in 4PM. Not applied.' };
    expect(outcomes).toEqual([{ id: 'audio', ...held }, { id: 'rename', status: 'saved' }, { id: 'delete', ...held }]);
    expect(fakeRock.value(101, 'AUDIO')).toBe('<p>Mics on</p>');
    expect(fakeRock.items.has(104)).toBe(true);
  });

  it('is not the caller themself', async () => {
    const selected = await sheet();
    presence = [101, 104].map((item) => ({ channel: FOUR, person: ME, name: 'Ada Editor', item }));
    expect((await apply(selected)).map((o) => o.status)).toEqual(['saved', 'saved', 'saved']);
  });

  it.each(['AUDIO', 'PLATFORM', 'SONGITEMID'])('stops a delete by holding %s, and every other lock is released', async (field) => {
    const selected = await sheet([DELETE]);
    const lock = await acquireFieldLock(FOUR, 104, field);
    try {
      expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'left', reason: 'Someone is editing this in 4PM. Not applied.' }]);
      expect(fakeRock.items.has(104)).toBe(true);
      expect(store.appended).toEqual([]);
    } finally {
      await lock!();
    }
    for (const key of ['ACTIVITYTITLE', 'AUDIO', 'DESCRIPTION', 'DURATION', 'PLATFORM', 'SONGITEMID']) {
      const free = await acquireFieldLock(FOUR, 104, key);
      expect(free).not.toBeNull();
      await free!();
    }
  });

  it('stops a delete when they open the activity after the locks are taken', async () => {
    const selected = await sheet([DELETE]);
    let reads = 0;
    fakeRock.get = async (url, params) => {
      // The second read of the target is the one made under the locks.
      if (url === '/ContentChannelItems' && params?.$orderby && params.$filter === `ContentChannelId eq ${FOUR}` && params.$top && ++reads === 2) {
        presence = [{ channel: FOUR, person: 900, name: 'Bea Cruz', item: 104 }];
      }
      return originals.get(url, params);
    };
    expect(await apply(selected, [DELETE])).toMatchObject([{ status: 'left', reason: 'Bea Cruz is editing this in 4PM. Not applied.' }]);
    expect(fakeRock.items.has(104)).toBe(true);
    // Refused before the way back, so no revision for a delete that never ran.
    expect(store.appended).toEqual([]);
  });

  it('stops a delete when the activity changed since the sheet read it', async () => {
    const selected = await sheet([DELETE]);
    fakeRock.setValue(104, 'DESCRIPTION', '<p>Envelopes</p>');
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'left', reason: 'This changed in 4PM since you looked. Not deleted.' }]);
    expect(fakeRock.items.has(104)).toBe(true);
    expect(store.appended).toEqual([]);
  });

  it('stops a delete when a value changes between the first read and the one under the locks', async () => {
    const selected = await sheet([DELETE]);
    let reads = 0;
    fakeRock.get = async (url, params) => {
      if (url === '/ContentChannelItems' && params?.$filter === `ContentChannelId eq ${FOUR}` && params.$top && ++reads === 2) {
        fakeRock.setValue(104, 'DURATION', '9');
      }
      return originals.get(url, params);
    };
    expect(await apply(selected, [DELETE])).toMatchObject([{ status: 'left', reason: 'This changed in 4PM since you looked. Not applied.' }]);
    expect(fakeRock.items.has(104)).toBe(true);
    expect(fakeRock.writes).toEqual([]);
  });
});

/** Fails or answers the presence read with these rows, and leaves the rest of the store as it was. */
function presenceAnswers(status: number, rows: unknown[] = []) {
  const storeFetch = global.fetch;
  global.fetch = (async (url: string, init?: RequestInit) =>
    String(url).includes('presence')
      ? ({ ok: status === 200, status, text: async () => JSON.stringify(rows) } as Response)
      : storeFetch(url, init)) as typeof fetch;
}

describe('presence', () => {
  it('writes nothing when who is editing cannot be read', async () => {
    const selected = await sheet();
    presenceAnswers(500);
    const outcomes = await apply(selected);
    expect(outcomes.map((o) => o.status === 'left' && o.reason)).toEqual(Array(3).fill('Could not check who is editing in 4PM. Not applied.'));
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  it('does not count someone who is only viewing', async () => {
    const selected = await sheet([AUDIO]);
    const now = new Date();
    presenceAnswers(200, [{
      channel_id: FOUR, person_id: 900, display_name: 'Bea Cruz', mode: 'viewing', editing_item_id: 101,
      last_heartbeat_at: now.toISOString(), expires_at: new Date(now.getTime() + 45_000).toISOString(),
    }]);
    expect(await apply(selected, [AUDIO])).toEqual([{ id: 'audio', status: 'saved' }]);
  });
});

/** Lets every lock held so far run out, as a stalled instance's would. */
function expireLocks() {
  const later = Date.now() + 61_000;
  jest.spyOn(Date, 'now').mockReturnValue(later);
}

describe('locks during a write', () => {
  it('holds every lock of the activity while it is deleted', async () => {
    const selected = await sheet([DELETE]);
    const free: unknown[] = [];
    fakeRock.del = async (url) => {
      for (const key of ['ACTIVITYTITLE', 'AUDIO']) free.push(await acquireFieldLock(FOUR, 104, key));
      await originals.del(url);
    };
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'saved' }]);
    expect(free).toEqual([null, null]);
  }, 15_000);

  it('deletes nothing when a lock ran out before the delete', async () => {
    const selected = await sheet([DELETE]);
    let reads = 0;
    fakeRock.get = async (url, params) => {
      if (url === '/ContentChannelItems' && params?.$filter === `ContentChannelId eq ${FOUR}` && params.$top && ++reads === 2) expireLocks();
      return originals.get(url, params);
    };
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'left', reason: 'Someone is editing this in 4PM. Not applied.' }]);
    expect(fakeRock.writes).toEqual([]);
  });

  it('deletes nothing when a lock runs out while the save is preparing the delete', async () => {
    const selected = await sheet([DELETE]);
    fakeRock.get = async (url, params) => {
      // The ownership read the bulk save makes just before it deletes.
      if (url === '/ContentChannelItems' && params?.$select === 'Id') expireLocks();
      return originals.get(url, params);
    };
    expect(await apply(selected, [DELETE])).toMatchObject([{ status: 'left' }]);
    expect(fakeRock.items.has(104)).toBe(true);
    expect(fakeRock.writes).toEqual([]);
  });

  it('says someone is editing when a field lock is taken just before the save', async () => {
    const selected = await sheet([AUDIO]);
    const storeFetch = global.fetch;
    let taken: Awaited<ReturnType<typeof acquireFieldLock>> = null;
    // Recording the way back is the last step before the save.
    global.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).includes('/rpc/')) taken = await acquireFieldLock(FOUR, 101, 'AUDIO');
      return storeFetch(url, init);
    }) as typeof fetch;
    expect(await apply(selected, [AUDIO])).toEqual([{ id: 'audio', status: 'left', reason: 'Someone is editing this in 4PM. Not applied.' }]);
    expect(fakeRock.writes).toEqual([]);
    await taken!();
  }, 15_000);

  it('records once when the lock runs out after a confirmed write and the read-back fails', async () => {
    const selected = await sheet([AUDIO]);
    let lost = false;
    let failed = false;
    fakeRock.patch = async (url, body) => { await originals.patch(url, body); expireLocks(); lost = true; };
    fakeRock.get = async (url, params) => {
      if (lost && !failed && isItemRead(url, params, 101)) { failed = true; throw new Error('timed out'); }
      return originals.get(url, params);
    };
    expect(await apply(selected, [AUDIO])).toEqual([{ id: 'audio', status: 'saved' }]);
    expect(entries().map((e) => e.field_key)).toEqual(['apply-point', 'AUDIO']);
  });
});

describe('a Rock error', () => {
  it('reports what was saved and what is left, and a retry writes no saved change twice', async () => {
    const detail: ApplyChange = { id: 'detail', kind: 'field', itemId: 3, field: 'DESCRIPTION', before: '', after: '<p>Series 4</p>' };
    const changes = [AUDIO, detail, DELETE];
    const selected = await sheet(changes);
    fakeRock.patch = async (url, body) => {
      if (url.startsWith('/AttributeValues/')) throw new Error('Rock is down');
      await originals.patch(url, body);
    };
    const outcomes = await apply(selected, changes);
    expect(outcomes).toEqual([
      { id: 'audio', status: 'left', reason: 'Rock could not save this in 4PM. Not applied.' },
      { id: 'detail', status: 'saved' },
      { id: 'delete', status: 'saved' },
    ]);

    fakeRock.patch = originals.patch;
    fakeRock.writes = [];
    const leftIds = new Set(outcomes.filter((o) => o.status === 'left').map((o) => o.id));
    expect(await apply(selected.filter((s) => leftIds.has(s.id)), changes)).toEqual([{ id: 'audio', status: 'saved' }]);
    expect(fakeRock.dataWrites()).toHaveLength(1);
  });

  it('keeps what was already deleted in the answer when a later change throws', async () => {
    fakeRock.addItem(FOUR, 105, 5, { ACTIVITYTITLE: '<p>Notices</p>', DURATION: '3' }, 'Notices');
    const changes: ApplyChange[] = [DELETE, { id: 'notices', kind: 'delete', itemId: 5, title: '<p>Notices</p>' }];
    const selected = await sheet(changes);
    let deleted = false;
    let failed = false;
    fakeRock.del = async (url) => { await originals.del(url); deleted = true; };
    fakeRock.get = async (url, params) => {
      if (deleted && !failed) { failed = true; throw new Error('Rock is down'); }
      return originals.get(url, params);
    };
    expect(await apply(selected, changes)).toEqual([
      { id: 'delete', status: 'saved' },
      { id: 'notices', status: 'left', reason: 'Could not apply this in 4PM. Try again.' },
    ]);
    expect(fakeRock.items.has(105)).toBe(true);
  });

  it('does not claim a save it could not read back', async () => {
    const selected = await sheet([AUDIO]);
    let tried = false;
    fakeRock.patch = async () => { tried = true; throw new Error('Rock is down'); };
    fakeRock.get = async (url, params) => {
      if (tried) throw new Error('Rock is down');
      return originals.get(url, params);
    };
    expect(await apply(selected, [AUDIO])).toEqual([{ id: 'audio', status: 'left', reason: 'Could not confirm this change. Check 4PM.' }]);
    expect(entries().map((e) => e.field_key)).toEqual(['apply-point']);
  });

  it('in one target leaves another target to apply', async () => {
    const four = await sheet([AUDIO]);
    const eleven = await sheet([AUDIO], ELEVEN);
    const stored = fakeRock.values.find((v) => v.EntityId === 101 && v.AttributeId === 7619)!;
    fakeRock.patch = async (url, body) => {
      if (url === `/AttributeValues/${stored.Id}`) throw new Error('Rock is down');
      await originals.patch(url, body);
    };
    expect(await apply(four, [AUDIO])).toMatchObject([{ status: 'left' }]);
    expect(await apply(eleven, [AUDIO], ELEVEN)).toEqual([{ id: 'audio', status: 'saved' }]);
    expect(fakeRock.value(201, 'AUDIO')).toBe('<p>Mics off</p>');
  });

  it('reads back a save that did not answer, and records it', async () => {
    const selected = await sheet([AUDIO]);
    let wrote = false;
    let failed = false;
    fakeRock.patch = async (url, body) => { await originals.patch(url, body); wrote = true; };
    fakeRock.get = async (url, params) => {
      if (wrote && !failed && isItemRead(url, params, 101)) { failed = true; throw new Error('timed out'); }
      return originals.get(url, params);
    };
    expect(await apply(selected, [AUDIO])).toEqual([{ id: 'audio', status: 'saved' }]);
    expect(entries().map((e) => e.field_key)).toEqual(['apply-point', 'AUDIO']);
  });

  it.each([
    ['did not land', false],
    ['landed', true],
  ])('leaves a field save that %s unconfirmed when the confirming read fails too', async (_label, lands) => {
    const selected = await sheet([AUDIO]);
    let tried = false;
    fakeRock.patch = async (url, body) => {
      tried = true;
      if (lands) await originals.patch(url, body);
      throw new Error('timed out');
    };
    fakeRock.get = async (url, params) => {
      if (tried && url === '/ContentChannelItems') throw new Error('Rock is down');
      return originals.get(url, params);
    };
    expect(await apply(selected, [AUDIO])).toEqual([{ id: 'audio', status: 'left', reason: 'Could not confirm this change. Check 4PM.' }]);
    expect(entries().map((e) => e.field_key)).toEqual(['apply-point']);
  });

  it('reads back a delete that did not answer: gone is saved, and recorded once', async () => {
    const selected = await sheet([DELETE]);
    fakeRock.del = async (url) => { await originals.del(url); throw new Error('timed out'); };
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'saved' }]);
    expect(entries().map((e) => [e.field_key, e.item_id])).toEqual([['apply-point', null], ['activity', 104], ['apply-delete', 104]]);
    expect(entries()[2]).toMatchObject({ after_value: '1', summary: entries()[1].summary });
  });

  it('reads back a delete that did not answer: still there is left', async () => {
    const selected = await sheet([DELETE]);
    fakeRock.del = async () => { throw new Error('Rock is down'); };
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'left', reason: 'Rock could not delete this in 4PM. Not applied.' }]);
    expect(entries().map((e) => e.field_key)).toEqual(['apply-point']);
  });

  it('does not claim a delete it could not read back', async () => {
    const selected = await sheet([DELETE]);
    let tried = false;
    fakeRock.del = async () => { tried = true; throw new Error('Rock is down'); };
    fakeRock.get = async (url, params) => {
      if (tried && url === '/ContentChannelItems') throw new Error('Rock is down');
      return originals.get(url, params);
    };
    expect(await apply(selected, [DELETE])).toEqual([{ id: 'delete', status: 'left', reason: 'Could not confirm the delete. Check 4PM.' }]);
  });
});

describe('what history could not put back is left alone', () => {
  const unsafe = '<p onclick="x">Mics on</p>';

  it.each([
    ['rich text a save would refuse', () => fakeRock.setValue(104, 'DESCRIPTION', unsafe)],
    ['no title', () => { fakeRock.setValue(104, 'ACTIVITYTITLE', ''); fakeRock.items.get(104)!.Title = ''; }],
    ['a duration longer than a day', () => fakeRock.setValue(104, 'DURATION', '2000')],
  ])('does not delete an activity with %s', async (_label, spoil) => {
    spoil();
    const selected = await sheet([DELETE]);
    expect(await apply(selected, [DELETE])).toEqual([
      { id: 'delete', status: 'left', reason: 'This activity holds details that could not be brought back. Delete it in 4PM.' },
    ]);
    expect(fakeRock.items.has(104)).toBe(true);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  it.each([
    ['rich text a save would refuse', AUDIO, 'AUDIO', unsafe],
    ['longer than history keeps', AUDIO, 'AUDIO', 'x'.repeat(10_000)],
    ['a duration longer than a day', { id: 'duration', kind: 'field', itemId: 1, field: 'DURATION', before: '5', after: '7' } as ApplyChange, 'DURATION', '2000'],
  ])('does not write over a value that is %s', async (_label, change, key, held) => {
    fakeRock.setValue(101, key, held);
    const selected = await sheet([change]);
    expect(selected).toHaveLength(1);
    expect(await apply(selected, [change])).toEqual([
      { id: change.id, status: 'left', reason: 'What 4PM holds now could not be brought back. Change it there.' },
    ]);
    expect(fakeRock.value(101, key)).toBe(held);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });

  const duration: ApplyChange = { id: 'duration', kind: 'field', itemId: 1, field: 'DURATION', before: '5', after: '7' };
  const title: ApplyChange = { id: 'title', kind: 'field', itemId: 1, field: 'ACTIVITYTITLE', before: '<p>Welcome</p>', after: '<p>Hello</p>' };
  it.each([
    ['duration', duration, 'DURATION', ''],
    ['title', title, 'ACTIVITYTITLE', ''],
    ['cell holding only markup a save would refuse', AUDIO, 'AUDIO', '<script></script>'],
  ])('fills a blank %s', async (_label, change, key, held) => {
    fakeRock.setValue(101, key, held);
    if (key === 'ACTIVITYTITLE') fakeRock.items.get(101)!.Title = '';
    expect(await apply(await sheet([change]), [change])).toEqual([{ id: change.id, status: 'saved' }]);
    expect(fakeRock.value(101, key)).toBe((change as { after: string }).after);
  });

  it('writes over the longest value history keeps', async () => {
    fakeRock.setValue(101, 'AUDIO', 'x'.repeat(9_999));
    expect(await apply(await sheet([AUDIO]), [AUDIO])).toEqual([{ id: 'audio', status: 'saved' }]);
  });
});

describe('who is editing, checked again as part of each write', () => {
  const BEA = { channel: FOUR, person: 900, name: 'Bea Cruz' };
  const WRITES: Array<[string, ApplyChange, number, string]> = [
    ['a field change', AUDIO, 101, 'AUDIO'],
    ['a delete', DELETE, 104, 'DESCRIPTION'],
  ];

  const wayBackRecorded = () => entries().some((e) => e.field_key === 'apply-point');

  /** Calls `then` on each store request from the one that records the way back on. */
  function fromWayBack(then: (url: string) => void | Promise<void>) {
    const storeFetch = global.fetch;
    global.fetch = (async (url: string, init?: RequestInit) => {
      if (wayBackRecorded()) await then(String(url));
      const answer = await storeFetch(url, init);
      if (wayBackRecorded()) await then(String(url));
      return answer;
    }) as typeof fetch;
  }

  /** Calls `then` when the write itself reads the activity, after the way back is recorded. */
  function atItemRead(itemId: number, then: () => void) {
    fakeRock.get = async (url, params) => {
      if (wayBackRecorded() && isItemRead(url, params, itemId)) then();
      return originals.get(url, params);
    };
  }

  async function expectLeft(outcomes: ApplyOutcome[], id: string, reason: string, itemId: number, key: string) {
    expect(outcomes).toEqual([{ id, status: 'left', reason }]);
    expect(fakeRock.writes).toEqual([]);
    expect(entries().map((e) => e.field_key)).toEqual(['apply-point']);
    const free = await acquireFieldLock(FOUR, itemId, key);
    expect(free).not.toBeNull();
    await free!();
  }

  it.each(WRITES)('leaves %s when someone starts editing while the way back is recorded', async (_label, change, itemId, key) => {
    const selected = await sheet([change]);
    const heldAtCheck: boolean[] = [];
    fromWayBack(async (url) => {
      presence = [{ ...BEA, item: itemId }];
      if (!url.includes('presence')) return;
      const lock = await acquireFieldLock(FOUR, itemId, key);
      heldAtCheck.push(lock === null);
      await lock?.();
    });
    await expectLeft(await apply(selected, [change]), change.id, 'Bea Cruz is editing this in 4PM. Not applied.', itemId, key);
    expect(heldAtCheck).toContain(true);
    expect(heldAtCheck).not.toContain(false);
  });

  it.each(WRITES)('leaves %s when someone starts editing while the write reads the activity', async (_label, change, itemId, key) => {
    const selected = await sheet([change]);
    atItemRead(itemId, () => {
      presence = [{ ...BEA, item: itemId }];
    });
    await expectLeft(await apply(selected, [change]), change.id, 'Bea Cruz is editing this in 4PM. Not applied.', itemId, key);
  });

  it.each(WRITES)('leaves %s when who is editing cannot be read at the last check', async (_label, change, itemId, key) => {
    const selected = await sheet([change]);
    fromWayBack((url) => {
      if (url.includes('presence')) throw new Error('presence is down');
    });
    await expectLeft(await apply(selected, [change]), change.id, 'Could not check who is editing in 4PM. Not applied.', itemId, key);
  });

  it.each(WRITES)('still writes %s when only the caller is editing by then', async (_label, change, itemId) => {
    const selected = await sheet([change]);
    atItemRead(itemId, () => {
      presence = [{ ...BEA, person: ME, item: itemId }];
    });
    expect(await apply(selected, [change])).toEqual([{ id: change.id, status: 'saved' }]);
  });
});

describe('applyToTarget by a caller who may not write', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is refused even for a target that already holds the value, without locks or writes', async () => {
    fakeRock.setValue(101, 'AUDIO', '<p>Mics off</p>');
    fakeRock.writes = [];
    fakeRock.reads = [];
    const lock = jest.spyOn(fieldLock, 'acquireFieldLock');
    const result = await runAsCaller({ ...editorSession('MNL'), personId: 1, personIds: [1] } as never, () =>
      applyToTarget({
        sourceChannelId: NINE,
        targetChannelId: FOUR,
        changes: [AUDIO],
        selected: [{ id: 'audio', targetItemId: 101, seen: '<p>Mics off</p>' }],
      }),
    );
    expect(result).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    expect(lock).not.toHaveBeenCalled();
    expect(fakeRock.reads.filter((url) => url.startsWith('/ContentChannelItems'))).toEqual([]);
    expect(fakeRock.writes).toEqual([]);
    expect(store.appended).toEqual([]);
  });
});
