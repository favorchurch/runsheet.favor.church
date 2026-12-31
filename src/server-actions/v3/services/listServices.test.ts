import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { readRockObjectCache, writeRockObjectCache } from '@/server-actions/internal/rockObjectCache';
import { globalEditor, editorOf, rosteredVolunteer, viewerOf } from '@/lib/v3/services/testSessions';
import { listServices, type ListServicesResult } from './listServices';
import { groupEventCards } from '@/lib/v3/services/eventCards';
import { SATURDAY_5PM } from './testRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
}));

const session = jest.mocked(getRockSession);
const details = jest.mocked(rockGetRunsheetDetails);

const CHANNELS = [
  { Id: 1, Name: 'MNL Crowne // December 13, 2026 // 9AM' },
  { Id: 2, Name: 'MNL Kids Church // December 13, 2026 // 9AM' },
  { Id: 3, Name: 'MNL Grow - Basics // December 19, 2026 // 2PM' },
  { Id: 4, Name: 'BNE Sunday // December 13, 2026 // 9AM' },
  { Id: 5, Name: 'MNL Crowne // December 6, 2026 // 9AM' },
  { Id: 6, Name: 'MNL // Runsheet Master Template' },
  { Id: 7, Name: 'MNL FY Night // December 18, 2026 // 7PM' },
];

const ids = (result: ListServicesResult) => (result.ok ? result.groups.flatMap((g) => g.services.map((s) => s.id)) : null);
const groups = (result: ListServicesResult) =>
  result.ok ? result.groups.map((g) => [g.key, g.services.map((s) => s.id)]) : null;

beforeEach(() => {
  jest.resetAllMocks();
  // Sunday 13 December 2026, 10:00 in Manila.
  jest.useFakeTimers({ now: new Date('2026-12-13T02:00:00Z') });
  jest.mocked(rockGet).mockResolvedValue(CHANNELS as never);
  jest.mocked(fetchGrowSchedules).mockResolvedValue([
    { id: 477, name: 'MNL Grow - Basics', iCalendarContent: SATURDAY_5PM, effectiveEndDate: null },
  ]);
  details.mockResolvedValue({ success: true, data: { columns: [], items: [] } } as never);
  jest.mocked(readRockObjectCache).mockResolvedValue({ hit: false });
  jest.mocked(writeRockObjectCache).mockResolvedValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('listServices access', () => {
  it('shows a Sunday volunteer only their service: no Kids, Grow or other campus', async () => {
    session.mockResolvedValue(rosteredVolunteer(['MNL:2026-12-13:09:00:00']) as never);
    const result = await listServices();
    expect(ids(result)).toEqual([1]);
    expect(result.ok && result.groups[0].services[0].flags).toEqual({
      youServe: true,
      changed: false,
      keyRolesUnfilled: false,
      teamOnly: null,
    });
    expect(result).toMatchObject({ ok: true, canPlan: false, campuses: ['MNL'] });
  });

  it('shows a Kids volunteer the Kids runsheet only, marked Kids team only', async () => {
    session.mockResolvedValue(rosteredVolunteer(['kids:MNL:2026-12-13:09:00:00']) as never);
    const result = await listServices();
    expect(ids(result)).toEqual([2]);
    expect(result.ok && result.groups[0].services[0].flags.teamOnly).toBe('Kids');
  });

  it('shows a Grow volunteer their Grow session only', async () => {
    session.mockResolvedValue({ rolesMap: { growViewer: ['477:2026-12-19'] }, access: { campusIds: [], runsheetCampuses: ['MNL'] } } as never);
    const result = await listServices();
    expect(ids(result)).toEqual([3]);
    expect(result.ok && result.groups[0].services[0].flags).toMatchObject({ youServe: true, teamOnly: 'Grow' });
  });

  it('keeps master templates and other campuses out of a planner list, and past services unless asked', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    expect(groups(await listServices())).toEqual([
      ['today', [1, 2]],
      ['week', [7, 3]],
    ]);
    expect(groups(await listServices({ archived: true }))).toEqual([
      ['today', [1, 2]],
      ['week', [7, 3]],
      ['archived', [5]],
    ]);
  });

  it('never lists past services to a viewer', async () => {
    session.mockResolvedValue(viewerOf('MNL') as never);
    expect(ids(await listServices({ archived: true }))).not.toContain(5);
  });

  it('refuses a session with no runsheet role', async () => {
    session.mockResolvedValue({ rolesMap: {} } as never);
    expect(await listServices()).toEqual({ ok: false, error: 'You do not have access to runsheets.' });
    expect(rockGet).not.toHaveBeenCalled();
  });

  it('reports a Rock failure', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    session.mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(rockGet).mockRejectedValue(new Error('Rock API error: 500') as never);
    expect(await listServices()).toEqual({ ok: false, error: 'Could not load services from Rock. Try again.' });
  });
});

describe('listServices paging', () => {
  const firstPage = Array.from({ length: 200 }, (_, i) => ({ Id: 5000 - i, Name: `BNE Sunday // December 20, 2026 // ${(i % 12) + 1}AM` }));
  const filters = () => jest.mocked(rockGet).mock.calls.map(([, p]) => String((p as { $filter?: string }).$filter));

  it('reads past the first page, fresh and keyed on the last Id, so older archived runsheets still list', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(rockGet).mockImplementation((async (_url: string, params?: { $filter?: string }) =>
      params?.$filter?.includes('Id lt 4801') ? [{ Id: 12, Name: 'MNL Crowne // March 1, 2026 // 9AM' }] : firstPage) as never);
    expect(groups(await listServices({ archived: true }))).toEqual([['archived', [12]]]);
    expect(filters()).toEqual(['ContentChannelTypeId eq 13', 'ContentChannelTypeId eq 13 and Id lt 4801']);
    expect(jest.mocked(rockGet).mock.calls.every(([, , noCache]) => noCache === true)).toBe(true);
  });

  it('lists a runsheet once even when two pages both return it', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    const page = [...firstPage.slice(0, 199), { Id: 4801, Name: 'MNL Crowne // March 1, 2026 // 9AM' }];
    jest.mocked(rockGet).mockImplementation((async (_url: string, params?: { $filter?: string }) =>
      params?.$filter?.includes('Id lt') ? [{ Id: 4801, Name: 'MNL Crowne // March 1, 2026 // 9AM' }] : page) as never);
    expect(groups(await listServices({ archived: true }))).toEqual([['archived', [4801]]]);
  });
});

describe('listServices filters and flags', () => {
  it('filters by type, campus and search', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    expect(ids(await listServices({ type: 'kids' }))).toEqual([2]);
    expect(ids(await listServices({ query: 'grow' }))).toEqual([3]);
    expect(ids(await listServices({ campus: 'BNE' }))).toEqual([]);
  });

  it('sets Changed from the unseen list', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    const result = await listServices({ unseenChannelIds: [7] });
    const changed = result.ok ? result.groups.flatMap((g) => g.services).filter((s) => s.flags.changed).map((s) => s.id) : [];
    expect(changed).toEqual([7]);
  });

  it('flags unfilled key roles for planners on upcoming runsheets only', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    details.mockImplementation((async (id: number) => ({
      success: true,
      data: {
        columns: [{ id: 1, key: 'PLATFORM', name: 'Platform', fieldTypeId: 18 }],
        items: id === 1 ? [{ id: 9, title: 'Roster: Service Director', order: 1, duration: 0, attributeValues: { PLATFORM: '' } }] : [],
      },
    })) as never);
    const result = await listServices({ archived: true });
    const flagged = result.ok ? result.groups.flatMap((g) => g.services).filter((s) => s.flags.keyRolesUnfilled).map((s) => s.id) : [];
    expect(flagged).toEqual([1]);
    expect(details.mock.calls.map(([id]) => id).sort()).toEqual([1, 2, 3, 7]);
  });

  it('does not read runsheets for key roles when the person cannot edit', async () => {
    session.mockResolvedValue(viewerOf('MNL') as never);
    await listServices();
    expect(details).not.toHaveBeenCalled();
  });
});

describe('listServices channel list cache', () => {
  it('uses the cached whole list and pages through Rock not at all', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(readRockObjectCache).mockResolvedValue({ hit: true, value: CHANNELS });
    expect(ids(await listServices())).toEqual([1, 2, 7, 3]);
    expect(jest.mocked(rockGet).mock.calls.filter(([url]) => url === '/ContentChannels')).toEqual([]);
    expect(writeRockObjectCache).not.toHaveBeenCalled();
  });

  it('on a miss reads every page fresh, then stores the whole list as one entry', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    await listServices();
    expect(jest.mocked(rockGet).mock.calls.every(([, , noCache]) => noCache === true)).toBe(true);
    expect(writeRockObjectCache).toHaveBeenCalledTimes(1);
    const [path, method, , value] = jest.mocked(writeRockObjectCache).mock.calls[0];
    expect([path, method]).toEqual(['/ContentChannels#all-runsheets', 'GET']);
    expect(value).toEqual(CHANNELS);
    // The cached list and the read are keyed the same way.
    expect(jest.mocked(readRockObjectCache).mock.calls[0].slice(0, 3)).toEqual(jest.mocked(writeRockObjectCache).mock.calls[0].slice(0, 3));
  });

  it('the cached list is the same for everyone: a volunteer still sees only their own service', async () => {
    jest.mocked(readRockObjectCache).mockResolvedValue({ hit: true, value: CHANNELS });
    session.mockResolvedValue(rosteredVolunteer(['MNL:2026-12-13:09:00:00']) as never);
    expect(ids(await listServices())).toEqual([1]);
  });
});

describe('listServices special event ids', () => {
  const EVENT = '5b1f7c52-8a43-8e10-9d2b-0c6a4f3e1a77';
  const EVENT_CHANNELS = [
    { Id: 20, Name: 'MNL Prayer Night // December 18, 2026 // 9AM', ForeignGuid: EVENT },
    { Id: 21, Name: 'MNL Prayer Night // December 18, 2026 // 7PM', ForeignGuid: EVENT },
    { Id: 22, Name: 'MNL Kids Prayer Night // December 18, 2026 // 9AM', ForeignGuid: EVENT },
    { Id: 23, Name: 'MNL Crowne // December 20, 2026 // 9AM', ForeignGuid: null },
    { Id: 24, Name: 'MNL Crowne // December 20, 2026 // 11AM' },
  ];
  const rows = (result: ListServicesResult) => (result.ok ? result.groups.flatMap((g) => g.services) : []);

  it('reads the event id in the same Rock request as Id and Name, with no added call', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(rockGet).mockResolvedValue(EVENT_CHANNELS as never);
    await listServices();
    const channelReads = jest.mocked(rockGet).mock.calls.filter(([url]) => url === '/ContentChannels');
    expect(channelReads).toHaveLength(1);
    expect((channelReads[0][1] as { $select: string }).$select).toBe('Id,Name,Guid,ForeignGuid,ForeignId');
    expect(jest.mocked(readRockObjectCache).mock.calls[0][2]).toMatchObject({ $select: 'Id,Name,Guid,ForeignGuid,ForeignId' });
  });

  it('carries the event id on each row; a runsheet with none has null', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(rockGet).mockResolvedValue(EVENT_CHANNELS as never);
    const found = Object.fromEntries(rows(await listServices()).map((r) => [r.id, r.eventId]));
    expect(found).toMatchObject({ 20: EVENT, 21: EVENT, 23: null, 24: null });
  });

  it('treats a cached entry without the id as ungrouped', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(readRockObjectCache).mockResolvedValue({
      hit: true,
      value: EVENT_CHANNELS.map(({ Id, Name }) => ({ Id, Name })),
    });
    const listed = rows(await listServices());
    expect(listed.every((r) => r.eventId === null)).toBe(true);
    expect(groupEventCards(listed).every((e) => e.kind === 'row')).toBe(true);
  });

  it('decides access per runsheet before any grouping: a viewer gets only the sessions they may open', async () => {
    session.mockResolvedValue(viewerOf('MNL') as never);
    jest.mocked(rockGet).mockResolvedValue(EVENT_CHANNELS as never);
    const listed = rows(await listServices());
    // The Kids session of the same event is not theirs, so it is not in the list at all.
    expect(listed.map((r) => r.id).sort()).not.toContain(22);
    expect(listed.filter((r) => r.eventId === EVENT).map((r) => r.id).sort()).toEqual([20, 21]);
  });

  it('leaves two regular Sunday services without an id as separate rows', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(rockGet).mockResolvedValue(EVENT_CHANNELS as never);
    const sundays = rows(await listServices()).filter((r) => r.id === 23 || r.id === 24);
    expect(groupEventCards(sundays).map((e) => e.kind)).toEqual(['row', 'row']);
  });
});

describe('listServices Global runsheets (543 C3)', () => {
  const WITH_GLOBAL = [
    ...CHANNELS,
    { Id: 90, Name: 'Global Prayer Night // December 20, 2026 // 6PM' },
    { Id: 91, Name: 'GLB Leaders Night // December 21, 2026 // 7PM' },
    { Id: 92, Name: 'Global Half Made // December 22, 2026 // 7PM', ForeignId: 424242 },
  ];
  const globals = (result: ListServicesResult) => ids(result)?.filter((id) => id >= 90);

  beforeEach(() => {
    jest.mocked(rockGet).mockResolvedValue(WITH_GLOBAL as never);
  });

  it('lists them for a campus viewer, an editor and an ALL editor, with and without a campus', async () => {
    const allEditor = {
      rolesMap: { editor: ['2'], viewer: ['2'] },
      access: { campusIds: [], runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] },
    };
    for (const who of [viewerOf('BNE'), editorOf('MNL'), allEditor]) {
      session.mockResolvedValue(who as never);
      expect(globals(await listServices({ keyRoles: false }))).toEqual([90, 91]);
      expect(globals(await listServices({ campus: 'BNE', keyRoles: false }))).toEqual([90, 91]);
    }
  });

  it('keeps them off a volunteer’s list, rostered on a Sunday service or on a Global event', async () => {
    for (const key of ['MNL:2026-12-13:09:00:00', 'global:801:2026-12-20']) {
      session.mockResolvedValue(rosteredVolunteer([key]) as never);
      expect(globals(await listServices())).toEqual([]);
    }
  });
});

describe('listServices and events without a runsheet', () => {
  const PRAYER = 'BEGIN:VEVENT\r\nDTSTART:20270120T180000\r\nEND:VEVENT';
  const answer = (channels: unknown[]) =>
    jest.mocked(rockGet).mockImplementation((async (url: string) => {
      if (url === '/Categories') return [{ Id: 171, ParentCategoryId: null }, { Id: 644, ParentCategoryId: 171 }];
      if (url === '/Schedules') return [{ Id: 1119, Name: 'Global Prayer Night', CategoryId: 644, iCalendarContent: PRAYER }];
      return channels;
    }) as never);

  it('gives them only when asked, and never among the services', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    answer(CHANNELS);
    expect(await listServices()).not.toHaveProperty('awaiting');
    expect(jest.mocked(rockGet).mock.calls.some(([url]) => url === '/Schedules')).toBe(false);
    const result = await listServices({ awaiting: 'all' });
    expect(result.ok && result.awaiting?.map((r) => r.name)).toEqual(['Global Prayer Night']);
    expect(result).not.toHaveProperty('awaitingUnread');
    expect(ids(result)).toEqual([1, 2, 7, 3]);
  });

  it('gives those of the campus asked for', async () => {
    session.mockResolvedValue(globalEditor as never);
    const sunday = 'BEGIN:VEVENT\r\nDTSTART:20270103T100000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT';
    jest.mocked(rockGet).mockImplementation((async (url: string) => {
      if (url === '/Categories') return [{ Id: 302, ParentCategoryId: 50 }, { Id: 303, ParentCategoryId: 50 }];
      if (url === '/Schedules') return [{ Id: 1, Name: 'MNL Crowne 9AM', CategoryId: 302, iCalendarContent: sunday }, { Id: 2, Name: 'BNE 10AM Service', CategoryId: 303, iCalendarContent: sunday }];
      return [];
    }) as never);
    const campuses = async (campus?: string) => {
      const result = await listServices({ awaiting: 'all', campus } as never);
      return result.ok ? [...new Set(result.awaiting?.map((r) => r.campus))].sort() : result.error;
    };
    expect(await campuses()).toEqual(['BNE', 'MNL']);
    expect(await campuses('BNE')).toEqual(['BNE']);
  });

  it('keeps the own campus of a viewer who has nothing else', async () => {
    session.mockResolvedValue(viewerOf('SEL') as never);
    answer([]);
    expect(await listServices({ awaiting: 'all' })).toMatchObject({ ok: true, campuses: ['SEL'], groups: [] });
  });

  it('lists the services when the schedules cannot be read', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    session.mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(rockGet).mockImplementation((async (url: string) => {
      if (url !== '/ContentChannels') throw new Error('down');
      return CHANNELS;
    }) as never);
    const result = await listServices({ awaiting: 'all' });
    expect(ids(result)).toEqual([1, 2, 7, 3]);
    expect(result).toMatchObject({ awaiting: [], awaitingUnread: true });
    expect(await listServices()).not.toHaveProperty('awaitingUnread');
  });
});
