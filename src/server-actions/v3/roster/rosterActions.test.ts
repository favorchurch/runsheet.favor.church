import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { approval } from '@/auth0-hooks/server/callerSession.testkit';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { REASON_REQUIRED_MESSAGE, READ_BACK_FAILED, WRITE_FAILED } from '@/v3/roster/responseMessages';
import { RockHttpError, rockGet, rockPut } from '@/server-actions/internal/rockFetch';
import { WRITE_LOCK_BUSY_MESSAGE, WRITE_LOCK_UNAVAILABLE_MESSAGE, WRITE_LOCK_WAIT_MS } from '@/server-actions/internal/writeLock';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { fetchKidsScheduleIds } from '@/server-actions/internal/rockKidsSchedules';
import { claimLease } from '@/server-actions/v3/services/createLease';
import { revalidatePath } from 'next/cache';
import { clearRefusedLookupsForTests, REFUSED_LOOKUP_TTL_MS } from './rockMyRoster';
import { getMyAssignments, getRosterCount, respondToAssignment } from './rosterActions';
import { campusToday } from '@/lib/v3/roster/rosterModel';
import { clearRosterCountsForTests } from './rosterCountCache';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPut: jest.fn(), RockHttpError: class RockHttpError extends Error { constructor(public status: number, message: string) { super(message); } } }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/server-actions/internal/rockKidsSchedules', () => ({ fetchKidsScheduleIds: jest.fn() }));
jest.mock('@/server-actions/v3/services/createLease', () => ({ claimLease: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);
const mockPut = jest.mocked(rockPut);
const mockClaimLease = jest.mocked(claimLease);
const revalidate = jest.mocked(revalidatePath);

const ME = 100;
const OTHER = 200;
const ICAL = (start: string, end: string) =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTEND:20260816T${end}\r\nDTSTART:20260816T${start}\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT\r\nEND:VCALENDAR`;

/** A small in-memory Rock that answers the OData reads the actions make. */
let db: Record<string, any[]>;

function seed() {
  db = {
    PersonAlias: [
      { Id: 1001, PersonId: ME },
      { Id: 1002, PersonId: ME }, // merged-in alias
      { Id: 2001, PersonId: OTHER },
    ],
    Attendances: [
      // MNL 11:30 service, waiting on me, team asks for a reason.
      { Id: 501, OccurrenceId: 901, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2099-01-04T11:30:00' },
      // MNL 5:30 service on my second alias, confirmed; a runsheet exists I may not view.
      { Id: 502, OccurrenceId: 902, PersonAliasId: 1002, RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true, StartDateTime: '2099-01-04T17:30:00' },
      // BNE 9AM, declined, reason optional.
      { Id: 503, OccurrenceId: 903, PersonAliasId: 1001, RSVP: 0, RequestedToAttend: true, ScheduledToAttend: false, DeclineReasonValueId: 729, StartDateTime: '2099-01-11T09:00:00' },
      // Removed by the scheduler: not an assignment any more.
      { Id: 504, OccurrenceId: 903, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: false, ScheduledToAttend: false, StartDateTime: '2099-01-11T09:00:00' },
      // Someone else's request.
      { Id: 601, OccurrenceId: 901, PersonAliasId: 2001, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2099-01-04T11:30:00' },
      // Mine, but in the past.
      { Id: 505, OccurrenceId: 904, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2000-01-02T11:30:00' },
    ],
    AttendanceOccurrences: [
      { Id: 901, GroupId: 19095, LocationId: 498, ScheduleId: 557, OccurrenceDate: '2099-01-04T00:00:00', DeclineReasonValueIds: '728,729' },
      { Id: 902, GroupId: 19109, LocationId: 661, ScheduleId: 558, OccurrenceDate: '2099-01-04T00:00:00', DeclineReasonValueIds: null },
      { Id: 903, GroupId: 30001, LocationId: 700, ScheduleId: 600, OccurrenceDate: '2099-01-11T00:00:00', DeclineReasonValueIds: '' },
      { Id: 904, GroupId: 19095, LocationId: 498, ScheduleId: 557, OccurrenceDate: '2000-01-02T00:00:00', DeclineReasonValueIds: null },
    ],
    Groups: [
      { Id: 19095, Name: 'MNL Worship Team', GroupTypeId: 99, CampusId: 1 },
      { Id: 19109, Name: 'MNL Production', GroupTypeId: 23, CampusId: 1 },
      { Id: 30001, Name: 'BNE Audio', GroupTypeId: 23, CampusId: 2 },
    ],
    GroupTypes: [
      { Id: 23, RequiresReasonIfDeclineSchedule: false },
      { Id: 99, RequiresReasonIfDeclineSchedule: true },
    ],
    Locations: [
      { Id: 498, Name: 'Off-Stage Director', ParentLocationId: 496 },
      { Id: 661, Name: 'Service Producer', ParentLocationId: null },
      { Id: 700, Name: 'FOH Engineer', ParentLocationId: 496 },
      { Id: 496, Name: 'Main Auditorium', ParentLocationId: null },
    ],
    Schedules: [
      { Id: 557, Name: 'MNL Crowne 11:30AM', iCalendarContent: ICAL('113000', '133000') },
      { Id: 558, Name: 'MNL Crowne 5:30PM', iCalendarContent: ICAL('173000', '193000') },
      // A Brisbane schedule: 9AM Brisbane time, never shifted to Manila.
      { Id: 600, Name: 'BNE Sunday 9AM', iCalendarContent: ICAL('090000', '103000') },
    ],
    DefinedValues: [
      { Id: 728, Value: 'Family Emergency', Order: 0 },
      { Id: 729, Value: 'Have to Work', Order: 1 },
      { Id: 730, Value: 'On Vacation / Out of Town', Order: 2 },
    ],
    ContentChannels: [
      { Id: 7001, Name: 'MNL Crowne // January 4, 2099 // 11:30AM', ContentChannelTypeId: 13 },
      { Id: 7002, Name: 'MNL Crowne // January 4, 2099 // 5:30PM', ContentChannelTypeId: 13 },
    ],
  };
}

function idsIn(filter: string, prop: string): number[] {
  return [...filter.matchAll(new RegExp(`\\b${prop} eq (\\d+)`, 'g'))].map((m) => Number(m[1]));
}

function fakeGet(url: string, params?: any): Promise<any> {
  const table = url.replace(/^\//, '');
  const filter: string = params?.$filter || '';
  let rows = db[table] || [];
  if (table === 'PersonAlias') rows = rows.filter((r) => idsIn(filter, 'PersonId').includes(r.PersonId));
  else if (table === 'Attendances' && /PersonAliasId eq/.test(filter)) {
    const aliases = idsIn(filter, 'PersonAliasId');
    rows = rows.filter((r) => aliases.includes(r.PersonAliasId));
  } else if (idsIn(filter, 'Id').length) rows = rows.filter((r) => idsIn(filter, 'Id').includes(r.Id));
  const after = /\bId gt (\d+)/.exec(filter);
  if (after) rows = rows.filter((r) => r.Id > Number(after[1]));
  // Rock sends no continuation link; without an explicit order its row order
  // is not stable, which the reversed order here stands in for.
  rows = params?.$orderby === 'Id asc' ? [...rows].sort((a, b) => a.Id - b.Id) : [...rows].reverse();
  const top = params?.$top !== undefined ? Number(params.$top) : rows.length;
  return Promise.resolve(JSON.parse(JSON.stringify(rows.slice(0, top))));
}

function fakePut(url: string, params?: any): Promise<any> {
  const row = db.Attendances.find((a) => a.Id === params.attendanceId);
  if (url.endsWith('ScheduledPersonConfirm')) Object.assign(row, { RSVP: 1, ScheduledToAttend: true, DeclineReasonValueId: null });
  if (url.endsWith('ScheduledPersonDecline')) Object.assign(row, { RSVP: 0, ScheduledToAttend: false, DeclineReasonValueId: params.declineReasonValueId ?? null });
  return Promise.resolve(null);
}

/** A rostered volunteer whose roster access covers only the 11:30 service. */
const SESSION = {
  personId: ME,
  personIds: [ME, OTHER],
  contact: { id: ME, campusId: 1 },
  rolesMap: { rosteredViewer: ['MNL:2099-01-04:11:30:00'] },
  access: { campusIds: [1], runsheetCampuses: ['MNL'] },
} as any;

const statusOf = (id: number) => {
  const row = db.Attendances.find((a) => a.Id === id);
  return { RSVP: row.RSVP, DeclineReasonValueId: row.DeclineReasonValueId ?? null };
};

beforeEach(() => {
  clearRefusedLookupsForTests();
  clearRosterCountsForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  seed();
  mockSession.mockResolvedValue(SESSION);
  mockGet.mockImplementation(fakeGet as any);
  mockPut.mockImplementation(fakePut as any);
  mockClaimLease.mockResolvedValue({
    status: 'held',
    lease: { renew: jest.fn(async () => 'ok' as const), release: jest.fn(async () => undefined) },
  });
  jest.mocked(fetchGrowSchedules).mockResolvedValue([]);
  jest.mocked(fetchKidsScheduleIds).mockResolvedValue(new Set());
});

/** Synthetic Crowne fixtures: persisted attendance survives schedule edits. */
describe('upcoming roster schedule eligibility', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    jest.setSystemTime(new Date('2026-12-18T08:00:00Z'));
    db.Attendances = [];
    db.AttendanceOccurrences = [];
    db.Schedules = [];
    const add = (id: number, time: string, date: string, props?: Record<string, unknown>, scheduleId = id) => {
      db.Attendances.push({
        Id: id, OccurrenceId: id, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: true,
        ScheduledToAttend: false, StartDateTime: `${date}T${time}:00:00`,
      });
      db.AttendanceOccurrences.push({
        Id: id, GroupId: 19095, LocationId: 498, ScheduleId: scheduleId,
        OccurrenceDate: `${date}T00:00:00`,
      });
      if (props) db.Schedules.push({
        Id: id, Name: `Fixture Crowne ${time}:00`, IsActive: true,
        iCalendarContent: ICAL(`${time}0000`, `${time}3000`), ...props,
      });
    };
    const day = '2026-12-20';
    add(610, '10', day, {});
    add(615, '15', day, { iCalendarContent: ICAL('150000', '153000')
      .replace('END:VEVENT', 'EXDATE:20261220/P1D\r\nEND:VEVENT') });
    add(616, '16', day, {});
    add(617, '17', day, { IsActive: false });
    add(618, '18', '2026-12-13', undefined, 617);
    add(619, '19', day); // Rock supplies no schedule metadata.
    add(620, '20', day, { EffectiveEndDate: '2026-12-19T00:00:00+08:00' });
    add(621, '21', day, { EffectiveStartDate: '2026-12-21T00:00:00+08:00' });
  });

  afterEach(() => { jest.useRealTimers(); });

  it('keeps same-day controls and history but omits explicitly cancelled upcoming assignments and counts', async () => {
    const result = await getMyAssignments({ from: '2026-12-01', to: '2026-12-31' });
    expect(result.success).toBe(true);
    expect(result.assignments.map((a) => a.attendanceId)).toEqual([618, 610, 616, 619]);
    await expect(getRosterCount()).resolves.toMatchObject({ success: true, personId: ME, count: 3 });
  });

  it('rejects stale accept/decline actions without mutating cancelled attendance, but accepts a valid control', async () => {
    await expect(respondToAssignment({ attendanceId: 615, response: 'accept' })).resolves.toMatchObject({ success: false });
    await expect(respondToAssignment({ attendanceId: 617, response: 'decline' })).resolves.toMatchObject({ success: false });
    expect(mockPut).not.toHaveBeenCalled();
    await expect(respondToAssignment({ attendanceId: 616, response: 'accept' })).resolves.toMatchObject({
      success: true, status: 'confirmed',
    });
    expect(mockPut).toHaveBeenCalledTimes(1);
  });

  it('refreshes an already visible assignment after Rock changes the schedule calendar', async () => {
    const snapshot = JSON.parse(JSON.stringify(db.Schedules));
    mockGet.mockImplementation(((url: string, params?: any, noCache?: boolean) => {
      if (url !== '/Schedules' || noCache) return fakeGet(url, params);
      const live = db.Schedules;
      db.Schedules = snapshot;
      try { return fakeGet(url, params); } finally { db.Schedules = live; }
    }) as any);
    const window = { from: '2026-12-01', to: '2026-12-31' };
    expect((await getMyAssignments(window)).assignments.map((a) => a.attendanceId)).toContain(610);

    const changed = db.Schedules.find((s) => s.Id === 610);
    changed.iCalendarContent = changed.iCalendarContent.replace('END:VEVENT', 'EXDATE:20261220/P1D\r\nEND:VEVENT');
    expect((await getMyAssignments(window)).assignments.map((a) => a.attendanceId)).not.toContain(610);
  });
});

describe('getMyAssignments', () => {
  it("returns the signed-in person's assignments across all their aliases and teams, and nobody else's", async () => {
    const res = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(res.success).toBe(true);
    expect(res.assignments.map((a) => a.attendanceId)).toEqual([501, 502, 503]);
    expect(res.assignments.map((a) => a.status)).toEqual(['needs-response', 'confirmed', 'declined']);
  });

  it('still loads the roster when Rock refuses the Locations and DefinedValues lookups (prod 401)', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockGet.mockImplementation(((url: string, params?: any) =>
      url === '/Locations' || url === '/DefinedValues'
        ? Promise.reject(new Error('Rock API error: 401 '))
        : fakeGet(url, params)) as any);
    const res = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(res.success).toBe(true);
    expect(res.assignments.map((a) => a.attendanceId)).toEqual([501, 502, 503]);
    expect(res.assignments[0]).toMatchObject({ team: 'MNL Worship Team', role: '', place: null, declineReasons: [] });
  });

  describe('a lookup Rock refuses', () => {
    const window = { from: '2099-01-01', to: '2099-01-31' };
    const lookups = () => mockGet.mock.calls.filter(([url]) => url === '/Locations' || url === '/DefinedValues').length;
    const failLookups = (message: string) =>
      mockGet.mockImplementation(((url: string, params?: any) =>
        url === '/Locations' || url === '/DefinedValues' ? Promise.reject(new Error(message)) : fakeGet(url, params)) as any);

    beforeEach(() => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    it('fresh calls bypass and do not fill lookup memory', async () => {
      failLookups('Rock API error: 401 ');
      await getMyAssignments(window);
      mockGet.mockClear();
      await runAsCaller(({ personId: 1, personIds: [1] } as CallerSession), () => getMyAssignments(window), { fresh: true });
      expect(lookups()).toBe(2);
      clearRefusedLookupsForTests();
      mockGet.mockClear();
      await runAsCaller(({ personId: 1, personIds: [1] } as CallerSession), () => getMyAssignments(window), { fresh: true });
      expect(lookups()).toBe(2);
      mockGet.mockClear();
      await getMyAssignments(window);
      expect(lookups()).toBe(2);
    });

    it('is not asked again until the time is up, then fills in once Rock allows it', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      failLookups('Rock API error: 401 ');
      await getMyAssignments(window);
      expect(lookups()).toBe(2);
      mockGet.mockClear();
      const skipped = await getMyAssignments(window);
      expect(lookups()).toBe(0);
      expect(skipped.assignments.map((a) => a.attendanceId)).toEqual([501, 502, 503]);

      now.mockReturnValue(1_000_000 + REFUSED_LOOKUP_TTL_MS + 1);
      mockGet.mockImplementation(fakeGet as any);
      const granted = await getMyAssignments(window);
      expect(granted.assignments[0]).toMatchObject({ role: 'Off-Stage Director', place: 'Main Auditorium' });
      now.mockRestore();
    });

    it('is asked again on the next load after any other failure', async () => {
      failLookups('Rock API error: 503 ');
      await getMyAssignments(window);
      mockGet.mockClear();
      mockGet.mockImplementation(fakeGet as any);
      const { assignments } = await getMyAssignments(window);
      expect(assignments[0]).toMatchObject({ role: 'Off-Stage Director' });
    });
  });

  it('reads aliases of the resolved person only, never household ids', async () => {
    await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    const aliasCalls = mockGet.mock.calls.filter(([url]) => url === '/PersonAlias');
    expect(aliasCalls.map(([, p]) => (p as any).$filter)).toEqual([`PersonId eq ${ME}`]);
  });

  it('gives campus-local times straight from the schedule, Brisbane included', async () => {
    const { assignments } = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    const [mnl, , bne] = assignments;
    expect(mnl).toMatchObject({ date: '2099-01-04', startTime: '11:30', endTime: '13:30', campus: 'MNL', timeZone: 'Asia/Manila' });
    expect(bne).toMatchObject({ date: '2099-01-11', startTime: '09:00', endTime: '10:30', campus: 'BNE', timeZone: 'Australia/Brisbane' });
  });

  it('describes role, team, place and the decline-reason rule', async () => {
    const { assignments } = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(assignments[0]).toMatchObject({
      service: 'MNL Crowne 11:30AM',
      role: 'Off-Stage Director',
      team: 'MNL Worship Team',
      place: 'Main Auditorium',
      requiresDeclineReason: true,
      declineReasons: [{ id: 728, label: 'Family Emergency' }, { id: 729, label: 'Have to Work' }],
    });
    expect(assignments[1]).toMatchObject({ requiresDeclineReason: false, place: null });
    expect(assignments[1].declineReasons).toHaveLength(3);
    expect(assignments[2]).toMatchObject({ declineReasonId: 729 });
  });

  it('links a viewable runsheet and says nothing about one the person may not view', async () => {
    const { assignments } = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(assignments[0].runsheet).toEqual({ channelId: 7001, title: 'MNL Crowne // January 4, 2099 // 11:30AM' });
    // 5:30PM has a runsheet in Rock, but this volunteer's access does not cover it.
    expect(assignments[1].runsheet).toBeNull();
    const json = JSON.stringify(assignments);
    expect(json).not.toContain('7002');
    expect(json).not.toContain('5:30PM //');
    expect(json).not.toContain('January 4, 2099 // 5:30PM');
  });

  it('falls back to the newest runsheet when no venue prefix matches', async () => {
    db.ContentChannels.push(
      { Id: 7003, Name: 'MNL Other // January 4, 2099 // 11:30AM', ContentChannelTypeId: 13 },
      { Id: 7009, Name: 'MNL Annex // January 4, 2099 // 11:30AM', ContentChannelTypeId: 13 },
    );
    db.Schedules.find((s) => s.Id === 557).Name = 'Sunday 11:30AM';
    const { assignments } = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(assignments[0].runsheet?.channelId).toBe(7009);
  });

  it('links the 5:30PM runsheet once the person may view it', async () => {
    mockSession.mockResolvedValue({ ...SESSION, rolesMap: { rosteredViewer: ['MNL:2099-01-04:11:30:00', 'MNL:2099-01-04:17:30:00'] } });
    const { assignments } = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(assignments[1].runsheet).toEqual({ channelId: 7002, title: 'MNL Crowne // January 4, 2099 // 5:30PM' });
  });

  it('keeps to the requested window by occurrence date', async () => {
    const { assignments } = await getMyAssignments({ from: '2099-01-05', to: '2099-01-31' });
    expect(assignments.map((a) => a.attendanceId)).toEqual([503]);
  });

  it('rejects a bad window without calling Rock', async () => {
    const res = await getMyAssignments({ from: '2099-02-01', to: '2099-01-01' });
    expect(res.success).toBe(false);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('fails soft when Rock is down', async () => {
    mockGet.mockRejectedValue(new Error('Rock API error: 500'));
    const res = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(res).toMatchObject({ success: false, assignments: [] });
    expect(res.error).not.toContain('500');
  });

  it('asks a signed-out caller to sign in', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    expect(await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' })).toMatchObject({ success: false, error: 'Sign in to see your roster.' });
  });
});

/** Rock list reads page at 500 rows and give up after 20 pages (rockMyRoster). */
const PAGE_SIZE = 500;
const MAX_PAGES = 20;

describe('paging past one Rock page', () => {
  it('reads every alias, so an assignment on an alias past the first page is listed and can be answered', async () => {
    for (let i = 0; i < PAGE_SIZE + 50; i++) db.PersonAlias.push({ Id: 50000 + i, PersonId: ME });
    const lastAlias = 50000 + PAGE_SIZE + 49;
    db.Attendances.push({ Id: 520, OccurrenceId: 902, PersonAliasId: lastAlias, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2099-01-04T17:30:00' });

    const { assignments } = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(assignments.map((a) => a.attendanceId)).toContain(520);
    const res = await respondToAssignment({ attendanceId: 520, response: 'accept' });
    expect(res).toEqual({ success: true, status: 'confirmed', declineReasonId: null });
  });

  it('reads every attendance page for one alias', async () => {
    const extra = PAGE_SIZE + 25;
    for (let i = 0; i < extra; i++) {
      db.Attendances.push({ Id: 10000 + i, OccurrenceId: 902, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2099-01-04T17:30:00' });
    }
    const { success, assignments } = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(success).toBe(true);
    expect(assignments).toHaveLength(3 + extra);
    expect(assignments.map((a) => a.attendanceId)).toContain(10000 + extra - 1);
  });

  it('reads exactly the page ceiling without failing', async () => {
    // Aliases 1001 and 1002 share one filter chunk; their seeded rows 501-505 plus these fill every page exactly.
    const extra = PAGE_SIZE * MAX_PAGES - 5;
    for (let i = 0; i < extra; i++) {
      db.Attendances.push({ Id: 100000 + i, OccurrenceId: 902, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2099-01-04T17:30:00' });
    }
    const res = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(res.success).toBe(true);
  });

  it('fails closed instead of returning a partial list past the page ceiling', async () => {
    for (let i = 0; i < PAGE_SIZE * MAX_PAGES; i++) {
      db.Attendances.push({ Id: 100000 + i, OccurrenceId: 902, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2099-01-04T17:30:00' });
    }
    const res = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(res).toMatchObject({ success: false, assignments: [] });
  });
});

describe('respondToAssignment', () => {
  it('accepts through Rock ScheduledPersonConfirm and returns the status read back', async () => {
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(mockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonConfirm', { attendanceId: 501 });
    expect(res).toEqual({ success: true, status: 'confirmed', declineReasonId: null });
  });

  it("refuses another person's attendance id without touching Rock, the same as a missing one", async () => {
    const other = await respondToAssignment({ attendanceId: 601, response: 'accept' });
    const missing = await respondToAssignment({ attendanceId: 999, response: 'accept' });
    expect(other).toMatchObject({ success: false, status: null, declineReasonId: null, failureKind: 'other' });
    expect(missing).toEqual(other);
    expect(mockPut).not.toHaveBeenCalled();
    expect(statusOf(601).RSVP).toBe(3);
  });

  it('rejects a decline without a reason when the team requires one, server-side', async () => {
    const res = await respondToAssignment({ attendanceId: 501, response: 'decline' });
    expect(res).toMatchObject({ success: false, status: 'needs-response' });
    expect(res.error).toBe(REASON_REQUIRED_MESSAGE);
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('declines with a required reason through ScheduledPersonDecline', async () => {
    const res = await respondToAssignment({ attendanceId: 501, response: 'decline', reasonValueId: 728 });
    expect(mockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonDecline', { attendanceId: 501, declineReasonValueId: 728 });
    expect(res).toEqual({ success: true, status: 'declined', declineReasonId: 728 });
  });

  it('rejects a reason this occurrence does not offer', async () => {
    const res = await respondToAssignment({ attendanceId: 501, response: 'decline', reasonValueId: 730 });
    expect(res.success).toBe(false);
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('cancels a confirmed assignment ("I can no longer serve") without a reason when none is required', async () => {
    const res = await respondToAssignment({ attendanceId: 502, response: 'cancel' });
    expect(mockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonDecline', { attendanceId: 502, declineReasonValueId: undefined });
    expect(res).toEqual({ success: true, status: 'declined', declineReasonId: null });
  });

  it('accepts instead after declining', async () => {
    const res = await respondToAssignment({ attendanceId: 503, response: 'accept' });
    expect(mockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonConfirm', { attendanceId: 503 });
    expect(res).toEqual({ success: true, status: 'confirmed', declineReasonId: null });
  });

  it('cancels an assignment that was scheduled without a request, reading the decline back', async () => {
    Object.assign(db.Attendances.find((r) => r.Id === 502), { RequestedToAttend: false, ScheduledToAttend: true });
    const res = await respondToAssignment({ attendanceId: 502, response: 'cancel' });
    expect(res).toEqual({ success: true, status: 'declined', declineReasonId: null });
    // The declined row stays visible in the list.
    const { assignments } = await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    expect(assignments.find((a) => a.attendanceId === 502)?.status).toBe('declined');
  });

  it('treats a retry of a response Rock already holds as done, without writing again', async () => {
    const res = await respondToAssignment({ attendanceId: 502, response: 'accept' });
    expect(res).toEqual({ success: true, status: 'confirmed', declineReasonId: null });
    const declined = await respondToAssignment({ attendanceId: 503, response: 'decline', reasonValueId: 729 });
    expect(declined).toEqual({ success: true, status: 'declined', declineReasonId: 729 });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('reports success from the read-back when Rock applied a write that timed out', async () => {
    mockPut.mockImplementation((async (url: string, params?: any) => {
      await fakePut(url, params);
      throw new Error('The operation was aborted due to timeout');
    }) as any);
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(res).toEqual({ success: true, status: 'confirmed', declineReasonId: null });
  });

  it('says it could not confirm when the write went through but the read-back failed', async () => {
    let attendanceReads = 0;
    mockGet.mockImplementation(((url: string, params?: any) => {
      if (url === '/Attendances' && ++attendanceReads > 2) return Promise.reject(new Error('Rock API error: 503'));
      return fakeGet(url, params);
    }) as any);
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(mockPut).toHaveBeenCalledTimes(1);
    expect(statusOf(501).RSVP).toBe(1);
    expect(res).toMatchObject({ success: false, status: 'needs-response', failureKind: 'temporary' });
    expect(res.error).toBe(READ_BACK_FAILED);
  });

  it('marks a failed pre-check read as temporary', async () => {
    mockGet.mockRejectedValue(new Error('network failed'));
    const result = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(result).toMatchObject({ success: false, failureKind: 'temporary' });
  });

  it('refuses a response that does not fit the current status', async () => {
    const res = await respondToAssignment({ attendanceId: 501, response: 'cancel' });
    expect(res).toMatchObject({ success: false, status: 'needs-response' });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('keeps the previous status when Rock rejects the write', async () => {
    mockPut.mockRejectedValue(new Error('Rock API error: 500 boom'));
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(res).toMatchObject({ success: false, status: 'needs-response' });
    expect(res.error).toBe(WRITE_FAILED);
    expect(statusOf(501).RSVP).toBe(3);
  });

  it.each([401, 403, 500])('classifies Rock HTTP %s without leaking its body', async (code) => {
    mockPut.mockRejectedValue(new RockHttpError(code, 'private Rock body'));
    const result = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(result).toMatchObject({ success: false, status: 'needs-response', failureKind: code === 500 ? 'temporary' : 'refused' });
    expect(JSON.stringify(result)).not.toContain('private Rock body');
  });

  it.each([401, 403])('preserves refusal %s when read-back fails', async (code) => {
    mockPut.mockRejectedValue(new RockHttpError(code, 'private'));
    let reads = 0;
    mockGet.mockImplementation(((url: string, params?: any) => {
      if (url === '/Attendances' && ++reads > 2) return Promise.reject(new Error('offline'));
      return fakeGet(url, params);
    }) as any);
    const result = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(result).toMatchObject({ success: false, status: 'needs-response', failureKind: 'refused' });
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('accepts a refused write when the read-back confirms it and leaves the other assignment alone', async () => {
    Object.assign(db.Attendances.find((row) => row.Id === 502), { RSVP: 3, ScheduledToAttend: false });
    mockPut.mockImplementation((async (url: string, params?: any) => {
      await fakePut(url, params);
      throw new RockHttpError(403, 'refused');
    }) as any);
    const result = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(result).toMatchObject({ success: true, status: 'confirmed' });
    expect(statusOf(502).RSVP).toBe(3);
  });

  it('never assumes success: a write Rock did not apply reports what Rock holds', async () => {
    mockPut.mockResolvedValue(null); // 204, but nothing changed
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(res).toMatchObject({ success: false, status: 'needs-response' });
  });

  it('keeps the previous status when both the write and the read-back fail', async () => {
    mockPut.mockRejectedValue(new Error('Rock API error: 503'));
    let attendanceReads = 0;
    mockGet.mockImplementation(((url: string, params?: any) => {
      if (url === '/Attendances' && ++attendanceReads > 2) return Promise.reject(new Error('Rock API error: 503'));
      return fakeGet(url, params);
    }) as any);
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(res).toMatchObject({ success: false, status: 'needs-response' });
  });

  it('refuses a past service', async () => {
    const res = await respondToAssignment({ attendanceId: 505, response: 'accept' });
    expect(res).toMatchObject({ success: false, status: 'needs-response' });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('rejects malformed input before reading the session', async () => {
    const res = await respondToAssignment({ attendanceId: -1, response: 'accept' });
    expect(res.success).toBe(false);
    expect(mockSession).not.toHaveBeenCalled();
    expect(await respondToAssignment({ attendanceId: 501, response: 'maybe' as any })).toMatchObject({ success: false });
  });

  it('refuses a session with no Rock person', async () => {
    mockSession.mockResolvedValue({ ...SESSION, contact: { id: 0 } });
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(res).toMatchObject({ success: false, status: null });
    expect(mockPut).not.toHaveBeenCalled();
  });
});

/** The requests that go to Rock, in order, as `<METHOD> <path>`, with a write's arguments. */
function rockRequests(release?: jest.Mock) {
  return [
    ...mockGet.mock.calls.map((call, i) => ({ at: mockGet.mock.invocationCallOrder[i], line: `GET ${call[0]}` })),
    ...mockPut.mock.calls.map((call, i) => ({ at: mockPut.mock.invocationCallOrder[i], line: `PUT ${call[0]} ${JSON.stringify(call[1])}` })),
    ...mockClaimLease.mock.calls.map((call, i) => ({ at: mockClaimLease.mock.invocationCallOrder[i], line: `LOCK ${call[0]}` })),
    ...(release ? release.mock.calls.map((_call, i) => ({ at: release.mock.invocationCallOrder[i], line: 'UNLOCK' })) : []),
  ]
    .sort((a, b) => a.at - b.at)
    .map((request) => request.line);
}

const ACCEPT_REQUESTS = [
  'GET /PersonAlias',
  'GET /Attendances',
  'GET /AttendanceOccurrences',
  'LOCK roster:19095:2099-01-04',
  'GET /PersonAlias',
  'GET /Attendances',
  'GET /AttendanceOccurrences',
  'GET /AttendanceOccurrences',
  'GET /Groups',
  'GET /Locations',
  'GET /Schedules',
  'GET /DefinedValues',
  'GET /GroupTypes',
  'GET /Locations',
  'PUT /Attendances/ScheduledPersonConfirm {"attendanceId":501}',
  'GET /Attendances',
];

const DECLINE_REQUESTS = [
  'GET /PersonAlias',
  'GET /Attendances',
  'GET /AttendanceOccurrences',
  'LOCK roster:19095:2099-01-04',
  'GET /PersonAlias',
  'GET /Attendances',
  'GET /AttendanceOccurrences',
  'GET /AttendanceOccurrences',
  'GET /Groups',
  'GET /Locations',
  'GET /Schedules',
  'GET /DefinedValues',
  'GET /GroupTypes',
  'GET /Locations',
  'PUT /Attendances/ScheduledPersonDecline {"attendanceId":501,"declineReasonValueId":728}',
  'GET /Attendances',
];

describe('respondToAssignment for the website, request by request', () => {
  it('accepts with exactly these requests under the roster lock', async () => {
    const release = jest.fn(async () => undefined);
    mockClaimLease.mockResolvedValue({ status: 'held', lease: { renew: jest.fn(async () => 'ok' as const), release } });

    await respondToAssignment({ attendanceId: 501, response: 'accept' });

    expect(mockClaimLease).toHaveBeenCalledWith('roster:19095:2099-01-04');
    expect(release).toHaveBeenCalledTimes(1);
    expect(rockRequests(release)).toEqual([...ACCEPT_REQUESTS, 'UNLOCK']);
    const occReads = mockGet.mock.calls.filter(([path]) => path === '/AttendanceOccurrences');
    expect(occReads.every((call) => call[2] === true)).toBe(true);
  });

  it('declines with exactly these requests under the roster lock', async () => {
    const release = jest.fn(async () => undefined);
    mockClaimLease.mockResolvedValue({ status: 'held', lease: { renew: jest.fn(async () => 'ok' as const), release } });

    await respondToAssignment({ attendanceId: 501, response: 'decline', reasonValueId: 728 });
    expect(mockClaimLease).toHaveBeenCalledWith('roster:19095:2099-01-04');
    expect(release).toHaveBeenCalledTimes(1);
    expect(rockRequests(release)).toEqual([...DECLINE_REQUESTS, 'UNLOCK']);
  });

  it('writes nothing when the roster lock stays busy', async () => {
    jest.useFakeTimers();
    try {
      mockClaimLease.mockResolvedValue({ status: 'busy' });

      let settled = false;
      const pending = respondToAssignment({ attendanceId: 501, response: 'accept' }).finally(() => {
        settled = true;
      });
      await jest.advanceTimersByTimeAsync(WRITE_LOCK_WAIT_MS - 100);
      expect(settled).toBe(false);
      expect(mockClaimLease.mock.calls.length).toBeGreaterThan(1);
      await jest.advanceTimersByTimeAsync(200);
      const res = await pending;

      expect(res).toEqual({
        success: false,
        status: 'needs-response',
        declineReasonId: null,
        failureKind: 'temporary',
        error: WRITE_LOCK_BUSY_MESSAGE,
      });
      expect(mockPut).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('saves on the website with the exact request sequence when Redis is unavailable', async () => {
    mockClaimLease.mockResolvedValue({ status: 'unavailable' });

    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });

    expect(res).toEqual({ success: true, status: 'confirmed', declineReasonId: null });
    expect(rockRequests()).toEqual(ACCEPT_REQUESTS);
  });

  it.each<[string, (occ: any) => void]>([
    ['team', (occ) => { occ.GroupId = 19109; }],
    ['date', (occ) => { occ.OccurrenceDate = '2099-01-11T00:00:00'; }],
  ])('refuses as changed when the row %s changes between first and second read', async (_field, mutate) => {
    let occReads = 0;
    mockGet.mockImplementation(((url: string, params?: any) => {
      if (url === '/AttendanceOccurrences' && ++occReads === 2) {
        mutate(db.AttendanceOccurrences.find((o) => o.Id === 901));
      }
      return fakeGet(url, params);
    }) as any);

    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });

    expect(res).toMatchObject({ success: false, failureKind: 'other', error: expect.stringMatching(/changed/i) });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it.each<[string, (occ: any) => void]>([
    ['team', (occ) => { occ.GroupId = 19109; }],
    ['date', (occ) => { occ.OccurrenceDate = '2099-01-11T00:00:00'; }],
  ])('refuses as changed when the row %s changes between the locked read and the read the decision is made from', async (_field, mutate) => {
    let occReads = 0;
    mockGet.mockImplementation(((url: string, params?: any) => {
      if (url === '/AttendanceOccurrences' && ++occReads === 3) {
        mutate(db.AttendanceOccurrences.find((o) => o.Id === 901));
      }
      return fakeGet(url, params);
    }) as any);

    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });

    expect(res).toMatchObject({ success: false, failureKind: 'other', error: expect.stringMatching(/changed/i) });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it.each<[string, () => void, RegExp]>([
    ['row disappears', () => { db.Attendances = db.Attendances.filter((a) => a.Id !== 501); }, /not found/i],
    ['alias moves to another person', () => { db.Attendances.find((a) => a.Id === 501)!.PersonAliasId = 2001; }, /not found/i],
    ['occurrence disappears', () => { db.AttendanceOccurrences = db.AttendanceOccurrences.filter((o) => o.Id !== 901); }, /changed/i],
  ])('writes nothing when the %s between first and second read', async (_case, mutate, message) => {
    let attReads = 0;
    mockGet.mockImplementation(((url: string, params?: any) => {
      if (url === '/Attendances' && ++attReads === 2) mutate();
      return fakeGet(url, params);
    }) as any);

    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });

    expect(res).toMatchObject({ success: false, failureKind: 'other', error: expect.stringMatching(message) });
    expect(mockPut).not.toHaveBeenCalled();
  });
});

describe('respondToAssignment for a connected assistant', () => {
  const asCaller = <T>(opts: Parameters<typeof runAsCaller>[2], work: () => Promise<T>) =>
    runAsCaller({ personId: ME, personIds: [ME] } as CallerSession, work, opts);
  const accept = (attendanceId: number) => respondToAssignment({ attendanceId, response: 'accept' });

  it('accepts the caller\'s own assignment in the write lane, with no approved list', async () => {
    await expect(asCaller({ writes: true }, () => accept(501))).resolves.toMatchObject({ success: true, status: 'confirmed' });
    expect(mockPut.mock.calls).toEqual([['/Attendances/ScheduledPersonConfirm', { attendanceId: 501 }]]);
  });

  it('writes nothing for someone else\'s assignment', async () => {
    await expect(asCaller({ writes: true }, () => accept(601))).resolves.toMatchObject({ success: false, status: null });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('writes nothing in the read lane and never asks for the lock', async () => {
    await expect(asCaller({}, () => accept(501))).resolves.toMatchObject({
      success: false,
      status: 'needs-response',
      error: 'Rock writes are not available on this path.',
    });
    expect(mockClaimLease).not.toHaveBeenCalled();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('refuses an assistant and writes nothing when Redis is unavailable', async () => {
    mockClaimLease.mockResolvedValue({ status: 'unavailable' });

    const result = await asCaller({ writes: true }, () => accept(501));

    expect(result).toEqual({
      success: false,
      status: 'needs-response',
      declineReasonId: null,
      failureKind: 'temporary',
      error: WRITE_LOCK_UNAVAILABLE_MESSAGE,
    });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it.each([undefined, approval(ME), approval()])(
    'never declines and never asks for the lock (approved: %j)',
    async (change) => {
      mockClaimLease.mockResolvedValue({ status: 'unavailable' });
      const result = await asCaller({ writes: true, change }, () =>
        respondToAssignment({ attendanceId: 501, response: 'decline', reasonValueId: 728 }),
      );
      expect(result).toMatchObject({ success: false, status: 'needs-response', failureKind: 'refused' });
      expect(result.error).toMatch(/nothing was sent/);
      expect(mockClaimLease).not.toHaveBeenCalled();
      expect(mockPut).not.toHaveBeenCalled();
    },
  );
});

describe('getRosterCount', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('counts upcoming assignments still needing a response, leaving out declines and past services', async () => {
    // 2099-01-03 23:30 in Manila is already 2099-01-04 01:30 in Brisbane.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }).setSystemTime(new Date('2099-01-03T15:30:00Z'));
    db.AttendanceOccurrences.push(
      { Id: 905, GroupId: 30001, LocationId: 700, ScheduleId: 600, OccurrenceDate: '2099-01-03T00:00:00', DeclineReasonValueIds: null },
      { Id: 906, GroupId: 19109, LocationId: 661, ScheduleId: 558, OccurrenceDate: '2099-01-03T00:00:00', DeclineReasonValueIds: null },
    );
    db.Attendances.push(
      // Brisbane, dated its yesterday: over.
      { Id: 506, OccurrenceId: 905, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2099-01-03T09:00:00' },
      // Manila, dated its today: still upcoming.
      { Id: 507, OccurrenceId: 906, PersonAliasId: 1001, RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2099-01-03T17:30:00' },
    );
    const res = await getRosterCount();
    // 501 and 507 need a response; 502 is confirmed; 503 is declined; 505 and 506 are past.
    expect(res).toEqual({ success: true, personId: ME, count: 2, readAt: '2099-01-03T15:30:00.000Z' });
  });

  const reads = () => mockGet.mock.calls.map(([url]) => url);
  /** The dates the Roster page and Home read. */
  const pageWindow = () => {
    const [y, m] = campusToday('MNL').split('-').map(Number);
    return { from: `${campusToday('MNL').slice(0, 7)}-01`, to: new Date(Date.UTC(y, m + 12, 0)).toISOString().slice(0, 10) };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const at = (iso: string) => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout'] }).setSystemTime(new Date(iso));

  it('reads two Rock tables for someone with nothing to answer, and none when asked again', async () => {
    at('2099-01-02T04:00:00Z');
    db.Attendances = db.Attendances.filter((row) => row.RSVP !== 3);
    await expect(getRosterCount()).resolves.toMatchObject({ success: true, count: 0 });
    expect(reads()).toEqual(['/PersonAlias', '/Attendances']);
    await getRosterCount();
    expect(reads()).toHaveLength(2);
  });

  it('leaves out the reads that only describe an assignment', async () => {
    at('2099-01-02T04:00:00Z');
    await getRosterCount();
    expect([...new Set(reads())].sort()).toEqual(['/AttendanceOccurrences', '/Attendances', '/Groups', '/PersonAlias', '/Schedules']);
  });

  it('reads nothing after Home or Roster has read the assignments, and gives the same number', async () => {
    at('2099-01-02T04:00:00Z');
    const page = await getMyAssignments(pageWindow());
    await settle();
    const before = reads().length;
    const waiting = page.assignments.filter((a) => a.status === 'needs-response' && a.date >= campusToday(a.campus)).length;
    expect(waiting).toBeGreaterThan(0);
    await expect(getRosterCount()).resolves.toMatchObject({ success: true, count: waiting });
    expect(reads()).toHaveLength(before);
  });

  it('keeps no number from a read of other dates', async () => {
    at('2099-01-02T04:00:00Z');
    await getMyAssignments({ from: '2099-01-01', to: '2099-01-31' });
    await settle();
    const before = reads().length;
    await getRosterCount();
    expect(reads().length).toBeGreaterThan(before);
  });

  it('shares one read between two asks at the same time', async () => {
    at('2099-01-02T04:00:00Z');
    await Promise.all([getRosterCount(), getRosterCount()]);
    expect(reads().filter((url) => url === '/PersonAlias')).toHaveLength(1);
  });

  it('counts one less right after an answer', async () => {
    at('2099-01-02T04:00:00Z');
    const first = await getRosterCount();
    await expect(respondToAssignment({ attendanceId: 501, response: 'accept' })).resolves.toMatchObject({ success: true });
    const second = await getRosterCount();
    expect(first.success && second.success && first.count - second.count).toBe(1);
  });

  it('never gives one person the number kept for another', async () => {
    at('2099-01-02T04:00:00Z');
    await getRosterCount();
    db.PersonAlias = db.PersonAlias.filter((row) => row.PersonId !== OTHER);
    mockSession.mockResolvedValue({ ...SESSION, personId: OTHER, contact: { id: OTHER, campusId: 1 } });
    await expect(getRosterCount()).resolves.toMatchObject({ success: true, personId: OTHER, count: 0 });
  });

  it('says so when Rock does not answer, and keeps nothing', async () => {
    at('2099-01-02T04:00:00Z');
    mockGet.mockRejectedValueOnce(new Error('Rock is down'));
    await expect(getRosterCount()).resolves.toMatchObject({ success: false });
    await expect(getRosterCount()).resolves.toMatchObject({ success: true });
  });
});

describe('getMyAssignments runsheet lookup', () => {
  const rosterWindow = { from: '2099-01-01', to: '2099-01-31' };
  const lookupDown = (url: string, params?: any) =>
    url === '/ContentChannels' ? Promise.reject(new Error('runsheet lookup down')) : fakeGet(url, params);

  it('lets an empty roster load while the runsheet lookup is down', async () => {
    db.PersonAlias = [];
    mockGet.mockImplementation(lookupDown as any);
    expect(await getMyAssignments(rosterWindow)).toEqual({ success: true, assignments: [] });
  });

  it('fails the roster when the runsheet lookup is down and there is an assignment to link', async () => {
    mockGet.mockImplementation(lookupDown as any);
    expect(await getMyAssignments(rosterWindow)).toEqual({
      success: false,
      assignments: [],
      error: 'Could not read your roster from Rock. Try again.',
    });
  });
});

describe('respondToAssignment refreshes cached tabs', () => {
  it('revalidates the roster once Rock accepts the response', async () => {
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(res.success).toBe(true);
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(revalidate).toHaveBeenCalledWith('/roster');
    expect(revalidate).not.toHaveBeenCalledWith('/', 'layout');
  });

  it('revalidates once Rock accepts a decline with its reason', async () => {
    const res = await respondToAssignment({ attendanceId: 501, response: 'decline', reasonValueId: 729 });
    expect(res.success).toBe(true);
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(revalidate).toHaveBeenCalledWith('/roster');
    expect(revalidate).not.toHaveBeenCalledWith('/', 'layout');
  });

  it('revalidates once when Rock rejects the write, since a failed PUT may still have been applied', async () => {
    mockPut.mockRejectedValueOnce(new Error('400 Bad Request') as never);
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(res.success).toBe(false);
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(revalidate).toHaveBeenCalledWith('/roster');
    expect(revalidate).not.toHaveBeenCalledWith('/', 'layout');
  });

  it('revalidates once when a PUT that threw was applied and the read-back confirms it', async () => {
    mockPut.mockImplementationOnce(async (url: any, params: any) => {
      await fakePut(url, params);
      throw new Error('timed out');
    });
    const res = await respondToAssignment({ attendanceId: 501, response: 'accept' });
    expect(res.success).toBe(true);
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(revalidate).toHaveBeenCalledWith('/roster');
  });

  it('does not revalidate a response refused before any write', async () => {
    await respondToAssignment({ attendanceId: 601, response: 'accept' });
    expect(mockPut).not.toHaveBeenCalled();
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('does not revalidate a response that already matches Rock', async () => {
    const res = await respondToAssignment({ attendanceId: 502, response: 'accept' });
    expect(res.success).toBe(true);
    expect(mockPut).not.toHaveBeenCalled();
    expect(revalidate).not.toHaveBeenCalled();
  });
});
