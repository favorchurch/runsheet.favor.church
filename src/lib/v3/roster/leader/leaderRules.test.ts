import { describe, expect, it } from '@jest/globals';
import type { GridOccupant } from './leaderTypes';
import {
  absoluteMinutes,
  blackoutOn,
  buildCell,
  cellStatus,
  compareConflicts,
  dedupeOccupants,
  isGap,
  ledGroupIds,
  leaderRoleIds,
  isRealIsoDate,
  nameMatches,
  normalizeQuery,
  windowError,
  personName,
  servicesClash,
} from './leaderRules';

describe('leaderRoleIds', () => {
  it('uses Rock\'s IsLeader flag and never Captain', () => {
    const { roleIds, usedFallback } = leaderRoleIds([
      { Id: 20, IsLeader: true },
      { Id: 69, IsLeader: true },
      { Id: 30, IsLeader: false },
      { Id: 77, IsLeader: 'True' },
    ]);
    expect([...roleIds].sort((a, b) => a - b)).toEqual([20, 77]);
    expect(usedFallback).toBe(false);
  });

  it('falls back to the known leader roles when Rock gave none, still without Captain', () => {
    for (const lookup of [null, [], [{ Id: 30, IsLeader: false }]]) {
      const { roleIds, usedFallback } = leaderRoleIds(lookup);
      expect([...roleIds].sort((a, b) => a - b)).toEqual([20, 55, 75]);
      expect(usedFallback).toBe(true);
    }
  });
});

describe('ledGroupIds', () => {
  const roles = new Set([20, 55]);
  it('counts serving-team memberships in a leader role only', () => {
    const ids = ledGroupIds(
      [
        { GroupId: 1, GroupRoleId: 20, GroupTypeId: 23 },
        { GroupId: 2, GroupRoleId: 30, GroupTypeId: 23 },
        { GroupId: 3, GroupRoleId: 20, GroupTypeId: 28 },
        { GroupId: 4, GroupRoleId: 55, GroupTypeId: 1 },
        { GroupId: 1, GroupRoleId: 55, GroupTypeId: 23 },
        { GroupId: 'x', GroupRoleId: 20, GroupTypeId: 23 },
      ],
      roles,
    );
    expect(ids).toEqual([1]);
  });
});

describe('cell status and gaps', () => {
  it('reads the personal roster\'s encoding and drops rows the scheduler removed', () => {
    expect(cellStatus({ RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true })).toBe('confirmed');
    expect(cellStatus({ RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false })).toBe('needs-response');
    expect(cellStatus({ RSVP: 'No', RequestedToAttend: false, ScheduledToAttend: false })).toBe('declined');
    expect(cellStatus({ RSVP: 3, RequestedToAttend: false, ScheduledToAttend: false })).toBeNull();
  });

  it('a gap is empty or all declined, whatever the head count', () => {
    expect(isGap([])).toBe(true);
    expect(isGap([{ status: 'declined' }, { status: 'declined' }])).toBe(true);
    expect(isGap([{ status: 'declined' }, { status: 'needs-response' }])).toBe(false);
    expect(isGap([{ status: 'confirmed' }])).toBe(false);
  });
});

const occupant = (attendanceId: number, personId: number | null, name: string, status: GridOccupant['status']): GridOccupant => ({
  attendanceId,
  personId,
  name,
  status,
  declineReasonId: null,
});

describe('dedupeOccupants and buildCell', () => {
  it('keeps one row per person: live beats declined, then newest', () => {
    const out = dedupeOccupants([
      occupant(1, 5, 'Ben Cruz', 'declined'),
      occupant(2, 5, 'Ben Cruz', 'needs-response'),
      occupant(3, 6, 'Ana Reyes', 'confirmed'),
      occupant(4, 6, 'Ana Reyes', 'confirmed'),
      occupant(5, 7, 'Cara Diaz', 'needs-response'),
      occupant(6, 7, 'Cara Diaz', 'confirmed'),
    ]);
    expect(out.map((o) => [o.name, o.attendanceId, o.status])).toEqual([
      ['Ana Reyes', 4, 'confirmed'],
      ['Ben Cruz', 2, 'needs-response'],
      ['Cara Diaz', 6, 'confirmed'],
    ]);
  });

  it('keeps unnamed-person rows apart', () => {
    expect(dedupeOccupants([occupant(1, null, 'Name unavailable', 'confirmed'), occupant(2, null, 'Name unavailable', 'confirmed')])).toHaveLength(2);
  });

  it('a multi-person cell with one pending person is not a gap; all declined is', () => {
    expect(buildCell(9, [occupant(1, 1, 'A', 'declined'), occupant(2, 2, 'B', 'needs-response')]).gap).toBe(false);
    expect(buildCell(9, [occupant(1, 1, 'A', 'declined'), occupant(2, 2, 'B', 'declined')]).gap).toBe(true);
    expect(buildCell(9, []).gap).toBe(true);
  });
});

describe('names and queries', () => {
  it('builds Nick Last and falls back to the first name', () => {
    expect(personName({ NickName: 'Bobby', FirstName: 'Robert', LastName: 'Lim' })).toBe('Bobby Lim');
    expect(personName({ NickName: '', FirstName: 'Robert', LastName: 'Lim' })).toBe('Robert Lim');
    expect(personName({})).toBe('');
  });

  it('matches every word, ignoring case and spacing', () => {
    expect(nameMatches('Ana Reyes', 'rey ana')).toBe(true);
    expect(nameMatches('Ana Reyes', 'ana cruz')).toBe(false);
    expect(nameMatches('Ana Reyes', '')).toBe(true);
  });

  it('normalizes a query and caps its length', () => {
    expect(normalizeQuery('  ana   re ')).toBe('ana re');
    expect(normalizeQuery(42)).toBe('');
    expect(normalizeQuery('x'.repeat(100))).toHaveLength(60);
  });
});

describe('windowError', () => {
  it('accepts a real window and rejects month 13 without throwing', () => {
    expect(windowError('2026-12-06', '2026-12-27')).toBeNull();
    expect(windowError('2026-13-01', '2026-12-27')).toMatch(/real/);
    expect(windowError('2026-02-30', '2026-03-01')).toMatch(/real/);
    expect(windowError('12/06/2026', '2026-12-27')).toMatch(/real/);
  });

  it('keeps the personal roster\'s window rules for real dates', () => {
    expect(windowError('2026-12-27', '2026-12-06')).toMatch(/before/);
    expect(windowError('2026-01-01', '2027-12-31')).toMatch(/at most/);
  });

  it('knows a real calendar date', () => {
    expect(isRealIsoDate('2028-02-29')).toBe(true);
    expect(isRealIsoDate('2027-02-29')).toBe(false);
  });
});

describe('blackoutOn', () => {
  const rows = [
    { PersonAliasId: 10, StartDate: '2026-12-05T00:00:00', EndDate: '2026-12-07T00:00:00', Title: 'Out of town', GroupId: null },
    { PersonAliasId: 20, StartDate: '2026-12-06T00:00:00', EndDate: '2026-12-06T00:00:00', Title: '', GroupId: null },
    { PersonAliasId: 30, StartDate: '2026-12-06T00:00:00', EndDate: '2026-12-06T00:00:00', Title: 'BNE only', GroupId: 5002 },
    { PersonAliasId: 40, StartDate: '2026-12-06T00:00:00', EndDate: null, Title: 'Open end', GroupId: null },
  ];
  const on = (alias: number[], date: string, group = 5001) => blackoutOn(rows, new Set(alias), date, group);

  it('returns Rock\'s reason across a multi-day blackout, inclusive of both ends', () => {
    expect(on([10], '2026-12-05')).toEqual({ reason: 'Out of town' });
    expect(on([10], '2026-12-07')).toEqual({ reason: 'Out of town' });
    expect(on([10], '2026-12-08')).toBeNull();
    expect(on([10], '2026-12-04')).toBeNull();
  });

  it('names a blackout with no reason "Unavailable"', () => {
    expect(on([20], '2026-12-06')).toEqual({ reason: 'Unavailable' });
  });

  it('applies a group-limited blackout only to that group', () => {
    expect(on([30], '2026-12-06', 5001)).toBeNull();
    expect(on([30], '2026-12-06', 5002)).toEqual({ reason: 'BNE only' });
  });

  it('counts an open end date as the start date only, and ignores other people\'s aliases', () => {
    expect(on([40], '2026-12-06')).toEqual({ reason: 'Open end' });
    expect(on([40], '2026-12-07')).toBeNull();
    expect(on([99], '2026-12-06')).toBeNull();
  });
});

describe('services that clash', () => {
  const manila = 'Asia/Manila';
  const brisbane = 'Australia/Brisbane';
  const svc = (scheduleId: number, startTime: string | null, endTime: string | null, timeZone = manila, date = '2026-12-06') => ({
    scheduleId,
    date,
    startTime,
    endTime,
    timeZone,
  });

  it('converts campus-local clocks to absolute minutes', () => {
    expect(absoluteMinutes('2026-12-06', '09:00', brisbane)).toBe(absoluteMinutes('2026-12-06', '07:00', manila));
  });

  it('overlapping clocks clash, back-to-back services do not', () => {
    expect(servicesClash(svc(1, '11:30', '13:30'), svc(2, '12:00', '14:00'))).toEqual({ clash: true, sameService: false });
    expect(servicesClash(svc(1, '11:30', '13:30'), svc(2, '13:30', '15:30'))).toEqual({ clash: false, sameService: false });
    expect(servicesClash(svc(1, '11:30', '13:30'), svc(2, '16:00', '17:00'))).toEqual({ clash: false, sameService: false });
  });

  it('the same schedule on the same date always clashes, even with no clock', () => {
    expect(servicesClash(svc(1, null, null), svc(1, null, null))).toEqual({ clash: true, sameService: true });
    // The same schedule a week later is a different service.
    expect(servicesClash(svc(1, '11:30', '13:30'), svc(1, '11:30', '13:30', manila, '2026-12-13')).clash).toBe(false);
  });

  it('a service with no start time cannot clash with a different schedule', () => {
    expect(servicesClash(svc(1, null, null), svc(2, '11:30', '13:30')).clash).toBe(false);
  });

  it('compares across campus time zones', () => {
    // 09:00-10:30 Brisbane is 07:00-08:30 Manila.
    expect(servicesClash(svc(1, '09:00', '10:30', brisbane), svc(2, '07:30', '08:00')).clash).toBe(true);
    expect(servicesClash(svc(1, '09:00', '10:30', brisbane), svc(2, '09:00', '10:30')).clash).toBe(false);
  });

  it('two services at the same minute with no end clash', () => {
    expect(servicesClash(svc(1, '11:30', null), svc(2, '11:30', null)).clash).toBe(true);
  });
});

describe('dedupeOccupants: which row wins', () => {
  it('a live row beats a declined row even when the declined row is newer', () => {
    const out = dedupeOccupants([occupant(10, 5, 'Ben Cruz', 'needs-response'), occupant(11, 5, 'Ben Cruz', 'declined')]);
    expect(out.map((o) => [o.attendanceId, o.status])).toEqual([[10, 'needs-response']]);
  });

  it('a confirmed row beats a pending row even when the pending row is newer', () => {
    const out = dedupeOccupants([occupant(10, 5, 'Ben Cruz', 'confirmed'), occupant(11, 5, 'Ben Cruz', 'needs-response')]);
    expect(out.map((o) => [o.attendanceId, o.status])).toEqual([[10, 'confirmed']]);
  });

  it('shows a person with only a decline as declined', () => {
    expect(dedupeOccupants([occupant(1, 5, 'Ben Cruz', 'declined'), occupant(2, 5, 'Ben Cruz', 'declined')]).map((o) => o.attendanceId)).toEqual([2]);
  });
});

describe('compareConflicts', () => {
  const conflict = (attendanceId: number, sameService: boolean, startTime: string | null) =>
    ({ attendanceId, sameService, sameTeam: false, team: '', role: '', service: '', campus: null, date: '2026-12-06', startTime, endTime: null, status: 'confirmed' }) as const;

  it('puts the same service first, then the earlier clock, then the lower attendance id', () => {
    const sorted = [conflict(5, false, '09:00'), conflict(4, true, '15:00'), conflict(3, false, '09:00'), conflict(2, false, null), conflict(1, true, '11:30')].sort(compareConflicts);
    expect(sorted.map((c) => c.attendanceId)).toEqual([1, 4, 3, 5, 2]);
  });
});

describe('a service that ends after midnight', () => {
  const at = (scheduleId: number, startTime: string, endTime: string | null) => ({ scheduleId, date: '2026-12-06', startTime, endTime, timeZone: 'Asia/Manila' });

  it('clashes with a service that starts before it ends', () => {
    expect(servicesClash(at(1, '23:00', '01:00'), at(2, '23:30', '23:59')).clash).toBe(true);
  });

  it('does not clash with one that starts after it ends', () => {
    expect(servicesClash(at(1, '20:00', '01:00'), at(2, '02:00', '03:00')).clash).toBe(false);
  });
});
