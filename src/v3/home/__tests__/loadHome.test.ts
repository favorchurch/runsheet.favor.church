import type { ServiceRow } from '@/lib/v3/services/serviceList';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { listServices } from '@/server-actions/v3/services/listServices';
import { v3GetChannelAwareness } from '@/server-actions/v3/store/awareness';
import { v3GetChangeLog } from '@/server-actions/v3/store/changeLog';
import { volunteerAssignments } from '@/v3/roster/fixtureData';
import { agoLabel, changeSummary, homeRows, loadHomeSections } from '../loadHome';

jest.mock('@/server-actions/v3/services/listServices', () => ({ listServices: jest.fn() }));
jest.mock('@/server-actions/v3/store/awareness', () => ({ v3GetChannelAwareness: jest.fn() }));
jest.mock('@/server-actions/v3/store/changeLog', () => ({ v3GetChangeLog: jest.fn() }));
const mockList = jest.mocked(listServices);
const mockAwareness = jest.mocked(v3GetChannelAwareness);
const mockLog = jest.mocked(v3GetChangeLog);

const NOW = new Date('2026-12-13T02:00:00Z');
const TODAY = '2026-12-13';

function row(id: number, date: string | null, over: Partial<ServiceRow> = {}): ServiceRow {
  return {
    id,
    title: `MNL Crowne // Sunday Service // ${date} // 9:00AM`,
    name: 'MNL Crowne',
    campus: 'MNL',
    kind: 'sunday' as ServiceRow['kind'],
    date,
    time: '9:00AM',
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

const awareness = (channelId: number, unseen: boolean, lastSeenRevision = 3) => ({
  success: true,
  available: true,
  awareness: {
    channelId,
    currentRevision: 5,
    activeUsers: [],
    seenMarker: { channelId, personId: 7, displayName: 'Bea', lastSeenRevision, seenAt: '' },
    seenMarkers: [],
    hasUnseenChanges: unseen,
  },
});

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

describe('loadHomeSections', () => {
  beforeEach(() => {
    mockList.mockReset();
    mockAwareness.mockReset();
    mockLog.mockReset();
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
    mockAwareness.mockImplementation(async (id) => awareness(id, id === 4101) as never);
    mockLog.mockResolvedValue({ success: true, available: true, entries: [entry(5, 'Sermon is now 45 min.', 12)] });

    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: volunteerAssignments(), now: NOW });

    expect(mockList).toHaveBeenCalledWith({ campus: 'MNL' });
    expect(mockLog).toHaveBeenCalledTimes(1);
    expect(mockLog).toHaveBeenCalledWith(4101, { sinceRevision: 3, limit: 20 });
    expect(result.canPlan).toBe(true);
    expect(result.services).toEqual({
      state: 'ready',
      items: [
        {
          id: 4101,
          date: TODAY,
          title: 'MNL Crowne · 9:00AM',
          youServe: 'FOH Engineer',
          changed: 'Changed 12 min ago',
          unfilled: true,
          teamOnly: undefined,
          href: '/services/4101',
        },
        {
          id: 4102,
          date: TODAY,
          title: 'MNL Crowne · 9:00AM',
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
          title: 'MNL Crowne · 9:00AM',
          summary: 'Sermon is now 45 min. Paolo Reyes, 12 min ago.',
          href: '/services/4101',
        },
      ],
    });
  });

  it('an unconfigured store means no changes, not an error', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY)] }] });
    mockAwareness.mockResolvedValue({ success: true, available: false, reason: 'unconfigured' });
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({ state: 'ready', items: [] });
    expect(mockLog).not.toHaveBeenCalled();
  });

  it('a failed awareness read is the changes error, and services still show', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY)] }] });
    mockAwareness.mockResolvedValue({ success: false, available: true, error: 'Failed to load awareness state.' });
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({ state: 'error' });
    expect(result.services.state).toBe('ready');
  });

  it('a failed change-log read is the changes error when every read failed', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY), row(2, TODAY)] }] });
    mockAwareness.mockImplementation(async (id) => awareness(id, true) as never);
    mockLog.mockResolvedValue({ success: false, available: true, error: 'Failed to load change log.' });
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
    mockAwareness.mockImplementation(async (id) =>
      (id === 4103 ? { success: false, available: true, error: 'Failed to load awareness state.' } : awareness(id, true)) as never,
    );
    mockLog.mockImplementation(async (id) =>
      id === 4101
        ? { success: true, available: true, entries: [entry(5, 'Sermon is now 45 min.', 12)] }
        : { success: false, available: true, error: 'Failed to load change log.' },
    );
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({
      state: 'ready',
      incomplete: true,
      items: [{ id: 4101, title: 'MNL Crowne · 9:00AM', summary: 'Sermon is now 45 min. Paolo Reyes, 12 min ago.', href: '/services/4101' }],
    });
    expect(result.services.state === 'ready' && result.services.items.map((s) => s.id)).toEqual([4101, 4102, 4103]);
  });

  it('one failed read beside reads with nothing unseen is incomplete, not the whole changes error', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'today', label: 'Today', services: [row(1, TODAY), row(2, TODAY)] }] });
    mockAwareness.mockImplementation(async (id) =>
      (id === 2 ? { success: false, available: true, error: 'Failed to load awareness state.' } : awareness(id, false)) as never,
    );
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    expect(result.changes).toEqual({ state: 'ready', items: [], incomplete: true });
  });

  it('a failed services list is the services error and reads no awareness', async () => {
    mockList.mockResolvedValue({ ok: false, error: 'Could not load services from Rock. Try again.' });
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: [], now: NOW });
    // Only the services error shows: no change read was tried, so changes report nothing to show.
    expect(result).toEqual({ services: { state: 'error' }, changes: { state: 'ready', items: [] }, canPlan: null });
    expect(mockAwareness).not.toHaveBeenCalled();
  });

  it('a declined assignment does not label the service as one you serve', async () => {
    mockList.mockResolvedValue({ ok: true, canPlan: false, campuses: [], groups: [{ key: 'later', label: 'Later', services: [row(4124, '2026-12-24')] }] });
    mockAwareness.mockResolvedValue(awareness(4124, false) as never);
    const declined = volunteerAssignments().map((a) => (a.attendanceId === 104 ? { ...a, status: 'declined' as const } : a));
    const result = await loadHomeSections({ campus: 'MNL', today: TODAY, assignments: declined, now: NOW });
    expect(result.services.state === 'ready' && result.services.items[0].youServe).toBeUndefined();
  });
});
