import type { ServiceRow } from '@/lib/v3/services/serviceList';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import type { HomeEventCard, HomeService } from '../types';
import { listServices } from '@/server-actions/v3/services/listServices';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import {
  fetchChannelChangeLog,
  fetchChannelsCurrentRevisions,
  fetchPersonSeenMarkers,
} from '@/server-actions/v3/internal/storeRepository';
import { volunteerAssignments } from '@/v3/roster/fixtureData';
import { agoLabel, changeSummary, homeRows, loadHomeSections } from '../loadHome';

jest.mock('@/server-actions/v3/services/listServices', () => ({ listServices: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/v3/internal/postgrestClient', () => ({ getV3StoreConfig: jest.fn() }));
jest.mock('@/server-actions/v3/internal/storeRepository', () => ({
  fetchChannelChangeLog: jest.fn(),
  fetchChannelsCurrentRevisions: jest.fn(),
  fetchPersonSeenMarkers: jest.fn(),
}));
const mockList = jest.mocked(listServices);
const mockSession = jest.mocked(getRockSession);
const mockConfig = jest.mocked(getV3StoreConfig);
const mockRevisions = jest.mocked(fetchChannelsCurrentRevisions);
const mockMarkers = jest.mocked(fetchPersonSeenMarkers);
const mockLog = jest.mocked(fetchChannelChangeLog);
const CONFIG = { url: 'https://store.test', key: 'k' } as never;

const NOW = new Date('2026-12-13T02:00:00Z');
const TODAY = '2026-12-13';

function row(id: number, date: string | null, over: Partial<ServiceRow> = {}): ServiceRow {
  return {
    id,
    title: `MNL Crowne // Sunday Service // ${date} // 9AM`,
    name: 'MNL Crowne',
    campus: 'MNL',
    kind: 'sunday' as ServiceRow['kind'],
    date,
    time: '9AM',
    group: 'later',
    canEdit: false,
    flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly: null },
    ...over,
  };
}

function entry(revision: number, summary: string, minutesAgo: number): V3ChangeLogEntry {
  return {
    id: revision,
    channelId: 4101,
    revision,
    entryIndex: 0,
    actorPersonId: 9,
    actorDisplayName: 'Paolo Reyes',
    changedAt: new Date(NOW.getTime() - minutesAgo * 60000).toISOString(),
    itemId: null,
    fieldKey: 'duration',
    beforeValue: null,
    afterValue: null,
    summary,
  };
}

/** Every listed service is at revision 5; the person last saw `seen` (revision per id, none when absent). */
function store(seen: Record<number, number>, current: Record<number, number> = {}) {
  mockRevisions.mockImplementation(async (_config, ids) => new Map(ids.map((id) => [id, current[id] ?? 5])));
  mockMarkers.mockImplementation(async (_config, ids, personId) =>
    new Map(
      ids
        .filter((id) => seen[id] !== undefined)
        .map((id) => [id, { channelId: id, personId, displayName: 'Bea', lastSeenRevision: seen[id], seenAt: '' }]),
    ),
  );
}

describe('labels', () => {
  it('says how long ago', () => {
    expect(agoLabel(new Date(NOW.getTime() - 20000).toISOString(), NOW)).toBe('just now');
    expect(agoLabel(new Date(NOW.getTime() - 12 * 60000).toISOString(), NOW)).toBe('12 min ago');
    expect(agoLabel(new Date(NOW.getTime() - 3 * 3600000).toISOString(), NOW)).toBe('3 hr ago');
    expect(agoLabel(new Date(NOW.getTime() - 26 * 3600000).toISOString(), NOW)).toBe('1 day ago');
    expect(agoLabel('not a date', NOW)).toBe('just now');
  });

  it('summarises the newest changes with who made the latest and when', () => {
    expect(changeSummary([entry(5, 'Sermon is now 45 min.', 12), entry(4, 'Wrap-up starts 3 min later', 30)], NOW)).toBe(
      'Sermon is now 45 min. Wrap-up starts 3 min later. Paolo Reyes, 12 min ago.',
    );
    const many = [1, 2, 3, 4, 5].map((n) => entry(n, `Change ${n}`, n));
    expect(changeSummary(many, NOW)).toBe('Change 1. Change 2. Change 3 and 2 more. Paolo Reyes, 1 min ago.');
  });

  it('keeps today and the next four upcoming services, dropping past and undated ones', () => {
    const rows = [
      row(1, '2026-12-12'),
      row(2, TODAY),
      row(3, null),
      ...[14, 15, 16, 17, 18].map((d) => row(d, `2026-12-${d}`)),
    ];
    expect(homeRows(rows, TODAY).map((r) => r.id)).toEqual([2, 14, 15, 16, 17]);
  });
});

describe('events on Home', () => {
  const EVENT = '5b1f7c52-8a43-8e10-9d2b-0c6a4f3e1a77';
  const session = (id: number, date: string, time: string, over: Partial<ServiceRow> = {}) =>
    row(id, date, { name: 'MNL Prayer Night', time, eventId: EVENT, ...over });

  it('counts an event card as one entry toward the upcoming limit and keeps every session of it', () => {
    const rows = [
      session(1, '2026-12-14', '9AM'),
      session(2, '2026-12-14', '7PM'),
      session(3, '2026-12-14', '11AM'),
      ...[15, 16, 17, 18].map((d) => row(d * 10, `2026-12-${d}`)),
    ];
    // The card is one of the four later entries (sessions by start time); counting sessions would leave only 150.
    expect(homeRows(rows, TODAY).map((r) => r.id)).toEqual([1, 3, 2, 150, 160, 170]);
  });

  it('does not let a lone session with an event id, or sessions with different ids, form a card', () => {
    const rows = [session(1, '2026-12-14', '9AM'), session(2, '2026-12-15', '9AM'), session(3, '2026-12-15', '7PM', { eventId: 'other' })];
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'later', label: 'Later', services: rows }] });
    return loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW }).then((result) => {
      expect(result.services.state === 'ready' && result.services.items.map((i) => ('sessions' in i ? 'card' : i.id))).toEqual([1, 2, 3]);
    });
  });

  it('builds one card whose sessions carry their own flags, and reads unseen changes for each session', async () => {
    mockSession.mockResolvedValue({ personId: 7, contact: { id: 7, fullName: 'Bea' } } as never);
    mockConfig.mockReturnValue(CONFIG);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const rows = [
      session(4201, '2026-12-18', '7PM', { flags: { youServe: false, changed: false, keyRolesUnfilled: true, teamOnly: null } }),
      session(4200, '2026-12-18', '9AM', { flags: { youServe: true, changed: false, keyRolesUnfilled: false, teamOnly: 'Grow' } }),
    ];
    mockList.mockResolvedValue({ ok: true, canPlan: true, campuses: ['MNL'], groups: [{ key: 'week', label: 'This week', services: rows }] });
    store({ 4200: 5, 4201: 3 });
    mockLog.mockResolvedValue([entry(5, 'Sermon is now 45 min.', 12)]);

    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });

    expect(mockRevisions).toHaveBeenCalledWith(CONFIG, [4200, 4201]);
    expect(mockLog).toHaveBeenCalledTimes(1);
    expect(mockLog.mock.calls[0][1]).toBe(4201);
    const items = result.services.state === 'ready' ? result.services.items : [];
    expect(items).toHaveLength(1);
    const card = items[0] as HomeEventCard;
    expect(card).toMatchObject({ kind: 'event', date: '2026-12-18', title: 'MNL Prayer Night' });
    expect(card.sessions).toEqual([
      { id: 4200, time: '9AM', youServe: '', changed: undefined, unfilled: undefined, teamOnly: 'Grow', href: '/services/4200' },
      { id: 4201, time: '7PM', youServe: undefined, changed: 'Changed 12 min ago', unfilled: true, teamOnly: undefined, href: '/services/4201' },
    ]);
    expect(result.changes.state === 'ready' && result.changes.items.map((c) => c.id)).toEqual([4201]);
  });
});

describe('loadHomeSections', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockSession.mockResolvedValue({ personId: 7, contact: { id: 7, fullName: 'Bea' } } as never);
    mockConfig.mockReturnValue(CONFIG);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('a reset that was given up before it changed anything is no change', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: true, campuses: ['MNL'], groups: [{ key: 'today', label: 'Today', services: [row(4101, TODAY), row(4102, TODAY)] }] });
    store({ 4101: 3, 4102: 3 });
    const point = { ...entry(4, 'Reset to template "Sunday Service".', 12), fieldKey: 'reset-point' };
    const mark = (how: string) => ({ ...entry(5, 'Reset to template "Sunday Service".', 12), fieldKey: 'reset-mark', beforeValue: how, afterValue: '4' });
    mockLog.mockImplementation(async (_config, id) => [mark(id === 4101 ? 'void' : 'done'), point]);

    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });

    expect(result.services.state === 'ready' && result.services.items.map((item) => 'changed' in item && item.changed)).toEqual([undefined, 'Changed 12 min ago']);
    expect(result.changes.state === 'ready' && result.changes.items.map((item) => item.id)).toEqual([4102]);
  });

  it('quotes no raw person key in a change (issue 497)', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: true, campuses: ['MNL'], groups: [{ key: 'today', label: 'Today', services: [row(4101, TODAY)] }] });
    store({ 4101: 3 });
    const key = '0f8fad5b-d9cb-469f-a165-70867728950e';
    mockLog.mockResolvedValue([{ ...entry(5, `Set PLATFORM on "Welcome" to "${key}"`, 12), fieldKey: 'PLATFORM', afterValue: key }]);

    const { changes } = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });

    expect(changes.state === 'ready' && changes.items.map((c) => c.summary)).toEqual([
      'Set People on "Welcome" to "Unknown person". Paolo Reyes, 12 min ago.',
    ]);
  });

  it('builds services with their flags and the changes the person has not seen', async () => {
    mockList.mockResolvedValue({
      ok: true,
      canPlan: true,
      campuses: ['MNL'],
      groups: [
        {
          key: 'today',
          label: 'Today',
          services: [
            row(4101, TODAY, { flags: { youServe: true, changed: false, keyRolesUnfilled: true, teamOnly: null } }),
            row(4102, TODAY, { flags: { youServe: true, changed: false, keyRolesUnfilled: false, teamOnly: 'Grow' } }),
          ],
        },
      ],
    });
    store({ 4101: 3, 4102: 5 });
    mockLog.mockResolvedValue([entry(5, 'Sermon is now 45 min.', 12)]);

    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: volunteerAssignments(), now: NOW });

    expect(mockList).toHaveBeenCalledWith({ campus: 'MNL' });
    // One read for every service's revision and one for the person's seen markers, not one per service.
    expect(mockRevisions).toHaveBeenCalledTimes(1);
    expect(mockRevisions).toHaveBeenCalledWith(CONFIG, [4101, 4102]);
    expect(mockMarkers).toHaveBeenCalledTimes(1);
    expect(mockMarkers).toHaveBeenCalledWith(CONFIG, [4101, 4102], 7);
    // The change log is read only where something is unseen.
    expect(mockLog).toHaveBeenCalledTimes(1);
    expect(mockLog).toHaveBeenCalledWith(CONFIG, 4101, { sinceRevision: 3, limit: 20 });
    expect(result.canPlan).toBe(true);
    expect(result.services).toEqual({
      state: 'ready',
      items: [
        {
          id: 4101,
          date: TODAY,
          title: 'MNL Crowne · 9AM',
          youServe: 'FOH Engineer',
          changed: 'Changed 12 min ago',
          unfilled: true,
          teamOnly: undefined,
          href: '/services/4101',
        },
        {
          id: 4102,
          date: TODAY,
          title: 'MNL Crowne · 9AM',
          youServe: '',
          changed: undefined,
          unfilled: undefined,
          teamOnly: 'Grow',
          href: '/services/4102',
        },
      ],
    });
    expect(result.changes).toEqual({
      state: 'ready',
      items: [
        {
          id: 4101,
          title: 'MNL Crowne · 9AM',
          summary: 'Sermon is now 45 min. Paolo Reyes, 12 min ago.',
          href: '/services/4101',
        },
      ],
    });
  });

  it('does not count an apply-point as a change, and still counts what the apply changed', async () => {
    mockList.mockResolvedValue({
      ok: true,
      canPlan: true,
      campuses: ['MNL'],
      groups: [{ key: 'today', label: 'Today', services: [row(4101, TODAY), row(4102, TODAY)] }],
    });
    store({});
    const point = (revision: number) => ({ ...entry(revision, 'Before changes from 9AM', 1), fieldKey: 'apply-point' });
    mockLog.mockImplementation(async (_config, channelId) =>
      // Newest first. 4101 took one applied change; 4102 holds a point that wrote nothing.
      channelId === 4101 ? [entry(5, 'Sermon is now 45 min.', 12), point(4)] : [point(5)],
    );

    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });

    expect(result.services).toMatchObject({ items: [{ id: 4101, changed: 'Changed 12 min ago' }, { id: 4102, changed: undefined }] });
    expect(result.changes).toEqual({
      state: 'ready',
      items: [{ id: 4101, title: 'MNL Crowne · 9AM', summary: 'Sermon is now 45 min. Paolo Reyes, 12 min ago.', href: '/services/4101' }],
    });
  });

  it('does not count the origin an apply-point records for a restored copy', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: true, campuses: ['MNL'], groups: [{ key: 'today', label: 'Today', services: [row(4101, TODAY)] }] });
    store({});
    const point = { ...entry(5, 'Before changes from 9AM', 12), fieldKey: 'apply-point' };
    mockLog.mockResolvedValue([{ ...point, id: 1000, entryIndex: 1, itemId: 104, fieldKey: 'apply-delete', beforeValue: '103' }, point]);

    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });

    expect(result.services).toMatchObject({ items: [{ id: 4101, changed: undefined }] });
    expect(result.changes).toMatchObject({ items: [] });
  });

  it('says an applied delete once, and does not count the link the apply logged with it', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: true, campuses: ['MNL'], groups: [{ key: 'today', label: 'Today', services: [row(4101, TODAY)] }] });
    store({});
    const removal = { ...entry(5, 'Deleted activity "Offering"', 12), itemId: 104, fieldKey: 'activity' };
    mockLog.mockResolvedValue([{ ...removal, id: 1000, entryIndex: 1, fieldKey: 'apply-delete', afterValue: '4' }, removal]);

    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });

    expect(result.changes).toMatchObject({ items: [{ id: 4101, summary: 'Deleted activity "Offering". Paolo Reyes, 12 min ago.' }] });
  });

  it('a service never opened counts every change as unseen; one with no changes yet has none', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY), row(2, TODAY)] }] });
    store({}, { 1: 2, 2: 0 });
    mockLog.mockResolvedValue([entry(2, 'Sermon is now 45 min.', 12)]);
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(mockLog).toHaveBeenCalledTimes(1);
    expect(mockLog).toHaveBeenCalledWith(CONFIG, 1, { sinceRevision: 0, limit: 20 });
    expect(result.changes.state === 'ready' && result.changes.items.map((c) => c.id)).toEqual([1]);
  });

  it('an unconfigured store means no changes, not an error', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY)] }] });
    mockConfig.mockReturnValue(null);
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({ state: 'ready', items: [] });
    expect(mockRevisions).not.toHaveBeenCalled();
    expect(mockLog).not.toHaveBeenCalled();
  });

  it('a failed revision or seen-marker read is the changes error, and services still show', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY)] }] });
    store({ 1: 3 });
    mockMarkers.mockRejectedValue(new Error('store down'));
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({ state: 'error' });
    expect(result.services.state).toBe('ready');
  });

  it('a session without a Rock person is the changes error, with no store read', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY)] }] });
    mockSession.mockResolvedValue({ personId: 0 } as never);
    store({ 1: 3 });
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({ state: 'error' });
    expect(mockMarkers).not.toHaveBeenCalled();
  });

  it('a failed change-log read is the changes error when every read failed', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY), row(2, TODAY)] }] });
    store({ 1: 3, 2: 3 });
    mockLog.mockRejectedValue(new Error('Failed to load change log.'));
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({ state: 'error' });
  });

  it('mixed reads keep the changes that loaded and flag the section incomplete', async () => {
    mockList.mockResolvedValue({
      ok: true,
      canPlan: false,
      campuses: [],
      groups: [{ key: 'today', label: 'Today', services: [row(4101, TODAY), row(4102, TODAY), row(4103, TODAY)] }],
    });
    store({ 4101: 3, 4102: 3, 4103: 3 });
    mockLog.mockImplementation(async (_config, id) => {
      if (id === 4101) return [entry(5, 'Sermon is now 45 min.', 12)];
      throw new Error('Failed to load change log.');
    });
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({
      state: 'ready',
      incomplete: true,
      items: [{ id: 4101, title: 'MNL Crowne · 9AM', summary: 'Sermon is now 45 min. Paolo Reyes, 12 min ago.', href: '/services/4101' }],
    });
    expect(result.services.state === 'ready' && result.services.items.map((s) => (s as HomeService).id)).toEqual([4101, 4102, 4103]);
  });

  it('one failed read beside reads with nothing unseen is incomplete, not the whole changes error', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY), row(2, TODAY)] }] });
    store({ 1: 5, 2: 3 });
    mockLog.mockRejectedValue(new Error('Failed to load change log.'));
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({ state: 'ready', items: [], incomplete: true });
  });

  it('a failed services list is the services error and reads no awareness', async () => {
    mockList.mockResolvedValue({ ok: false, error: 'Could not load services from Rock. Try again.' });
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    // Only the services error shows: no change read was tried, so changes report nothing to show.
    expect(result).toEqual({ services: { state: 'error' }, changes: { state: 'ready', items: [] }, canPlan: null });
    expect(mockRevisions).not.toHaveBeenCalled();
    expect(mockMarkers).not.toHaveBeenCalled();
  });

  it('a declined assignment does not label the service as one you serve', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'later', label: 'Later', services: [row(4124, '2026-12-24')] }] });
    store({ 4124: 5 });
    const declined = volunteerAssignments().map((a) => (a.attendanceId === 104 ? { ...a, status: 'declined' as const } : a));
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: declined, now: NOW });
    expect(result.services.state === 'ready' && (result.services.items[0] as HomeService).youServe).toBeUndefined();
  });
});
