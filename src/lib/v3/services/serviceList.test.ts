import { describe, expect, it } from '@jest/globals';
import { buildServiceRow, groupServices, matchesServiceFilter, serviceGroup, type ServiceGroupKey, type ServiceRow } from './serviceList';
import { rosteredVolunteer } from './testSessions';

// Sunday 13 December 2026, 10:00 in Manila.
const now = new Date('2026-12-13T02:00:00Z');
const row = (id: number, title: string, session: object = {}, growSchedules = []) =>
  buildServiceRow({ id, title, canEdit: true, session, growSchedules, now });

describe('serviceGroup', () => {
  it.each([
    ['2026-12-12', 'archived'],
    ['2026-12-13', 'today'],
    ['2026-12-14', 'week'],
    ['2026-12-19', 'week'],
    ['2026-12-20', 'later'],
    [null, 'later'],
  ] as Array<[string | null, ServiceGroupKey]>)('puts %s in %s on Sunday the 13th', (date, group) => {
    expect(serviceGroup(date, '2026-12-13')).toBe(group);
  });

  it('runs This week to Saturday from midweek', () => {
    expect(serviceGroup('2026-12-19', '2026-12-17')).toBe('week');
    expect(serviceGroup('2026-12-20', '2026-12-17')).toBe('later');
  });
});

describe('buildServiceRow', () => {
  it('reads campus, kind, date and time from the title', () => {
    expect(row(1, 'MNL Crowne // December 13, 2026 // 9AM')).toMatchObject({
      id: 1,
      name: 'MNL Crowne',
      campus: 'MNL',
      kind: 'sunday',
      date: '2026-12-13',
      time: '9AM',
      group: 'today',
      flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly: null },
    });
  });

  it('reads today on the runsheet campus clock', () => {
    // 15:00 UTC on the 12th is already the 13th in Seoul but still the 12th in Manila.
    const late = new Date('2026-12-12T15:00:00Z');
    const build = (title: string) => buildServiceRow({ id: 1, title, canEdit: true, session: {}, growSchedules: [], now: late });
    expect(build('SEL Sunday // December 13, 2026 // 11AM').group).toBe('today');
    // Still Saturday in Manila, whose week ends that day.
    expect(build('MNL Crowne // December 13, 2026 // 11AM').group).toBe('later');
    expect(build('MNL Crowne // December 12, 2026 // 11AM').group).toBe('today');
  });

  it('marks Kids and Grow rows team only', () => {
    expect(row(2, 'MNL Kids Church // December 13, 2026 // 9AM').flags.teamOnly).toBe('Kids');
    expect(row(3, 'MNL Grow - Basics // December 19, 2026 // 2PM').flags.teamOnly).toBe('Grow');
  });

  it('flags services the person serves on from their roster keys', () => {
    const session = rosteredVolunteer(['MNL:2026-12-13:09:00:00', 'kids:MNL:2026-12-20:09:00:00']);
    expect(row(1, 'MNL Crowne // December 13, 2026 // 9AM', session).flags.youServe).toBe(true);
    expect(row(2, 'MNL Crowne // December 13, 2026 // 11AM', session).flags.youServe).toBe(false);
    expect(row(3, 'MNL Kids Church // December 20, 2026 // 9AM', session).flags.youServe).toBe(true);
    // A Sunday key never counts for the Kids runsheet at the same time.
    expect(row(4, 'MNL Kids Church // December 13, 2026 // 9AM', session).flags.youServe).toBe(false);
  });

  it('flags Grow services from Grow occurrence keys', () => {
    const schedules = [{ id: 477, name: 'MNL Grow - Basics', iCalendarContent: '' }];
    const session = { rolesMap: { growViewer: ['477:2026-12-19'] } };
    expect(buildServiceRow({ id: 1, title: 'MNL Grow - Basics // December 19, 2026 // 2PM', canEdit: false, session, growSchedules: schedules as never, now }).flags.youServe).toBe(true);
  });
});

describe('filters and groups', () => {
  const rows: ServiceRow[] = [
    row(1, 'MNL Crowne // December 13, 2026 // 11AM'),
    row(2, 'MNL Crowne // December 13, 2026 // 9AM'),
    row(3, 'BNE Sunday // December 20, 2026 // 9AM'),
    row(4, 'MNL FY Night // December 18, 2026 // 7PM'),
    row(5, 'MNL Crowne // December 6, 2026 // 9AM'),
    row(6, 'MNL Crowne // November 29, 2026 // 9AM'),
  ];

  it('filters by campus, type and search text', () => {
    expect(rows.filter((r) => matchesServiceFilter(r, { campus: 'BNE' })).map((r) => r.id)).toEqual([3]);
    expect(rows.filter((r) => matchesServiceFilter(r, { type: 'youth' })).map((r) => r.id)).toEqual([4]);
    expect(rows.filter((r) => matchesServiceFilter(r, { query: '  fy NIGHT ' })).map((r) => r.id)).toEqual([4]);
    expect(rows.filter((r) => matchesServiceFilter(r, {})).length).toBe(6);
  });

  it('groups in display order, soonest first, Archived newest first, empty groups dropped', () => {
    expect(groupServices(rows).map((g) => [g.label, g.services.map((s) => s.id)])).toEqual([
      ['Today', [2, 1]],
      ['This week', [4]],
      ['Later', [3]],
      ['Archived', [5, 6]],
    ]);
    expect(groupServices([rows[2]]).map((g) => g.key)).toEqual(['later']);
  });
});

describe('a Global runsheet row (543 C3)', () => {
  const now = new Date('2026-12-27T01:00:00Z');
  const build = (title: string, clockCampus?: 'MNL' | 'BNE' | 'SEL') =>
    buildServiceRow({ id: 1, title, canEdit: false, session: {}, growSchedules: [], now, clockCampus });

  it('carries the campus clock’s date and time, and Manila’s beside them', () => {
    const title = 'Global Watch Night // December 31, 2026 // 11PM';
    expect(build(title, 'BNE')).toMatchObject({
      campus: null,
      date: '2027-01-01',
      time: '1AM',
      global: { campus: 'BNE', manilaDate: '2026-12-31', manilaTime: '11PM' },
    });
    expect(build(title, 'SEL')).toMatchObject({ date: '2027-01-01', time: '12AM' });
    expect(build(title)).toMatchObject({ date: '2026-12-31', time: '11PM', global: { campus: 'MNL' } });
  });

  it.each([
    ['Kids', 'kids', 'Global Kids Night // December 31, 2026 // 6PM', 'MNL Kids Church // December 27, 2026 // 9AM'],
    ['Grow', 'grow', 'Global Grow Night // December 31, 2026 // 6PM', 'MNL Grow - Basics // December 27, 2026 // 2PM'],
  ])('shows no team label with %s in its name, and a campus one keeps it', (label, kind, shared, own) => {
    for (const campus of ['MNL', 'BNE', 'SEL'] as const) {
      expect(build(shared, campus)).toMatchObject({ kind, flags: { teamOnly: null } });
    }
    expect(build(own)).toMatchObject({ kind, flags: { teamOnly: label } });
  });

  it('leaves a title with no time as it reads', () => {
    expect(build('Global Prayer Night // December 31, 2026', 'BNE')).toMatchObject({ date: '2026-12-31', time: '' });
  });

  it('passes every campus filter, and a campus row has no global field', () => {
    const shared = build('Global Prayer Night // December 27, 2026 // 6PM', 'BNE');
    for (const campus of ['MNL', 'BNE', 'SEL'] as const) expect(matchesServiceFilter(shared, { campus })).toBe(true);
    const own = build('MNL Crowne // December 27, 2026 // 10AM', 'BNE');
    expect(own).toMatchObject({ date: '2026-12-27', time: '10AM' });
    expect(own.global).toBeUndefined();
    expect(matchesServiceFilter(own, { campus: 'BNE' })).toBe(false);
  });
});
