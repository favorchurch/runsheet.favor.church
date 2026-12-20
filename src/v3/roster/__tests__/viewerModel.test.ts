import type { ViewerTeam } from '@/lib/v3/roster/viewer/viewerTypes';
import { assignment } from '../fixtureData';
import {
  defaultTeam,
  emptyWindowNote,
  landing,
  nextAssignmentTeam,
  openNote,
  teamGroups,
  windowEnd,
  windowLabel,
  windowStart,
} from '../viewer/viewerModel';
import { staffScope, volunteerScope } from '../viewer/fixtureData';

const team = (groupId: number, name: string, over: Partial<ViewerTeam> = {}): ViewerTeam => ({
  groupId,
  name,
  campus: 'MNL',
  timeZone: 'Asia/Manila',
  led: false,
  via: 'member',
  ...over,
});

describe('the six-week window', () => {
  it('starts today, steps by 42 days either way and reads 42 days', () => {
    expect(windowStart('2026-12-20', 0)).toBe('2026-12-20');
    expect(windowStart('2026-12-20', 1)).toBe('2027-01-31');
    expect(windowStart('2026-12-20', -1)).toBe('2026-11-08');
    expect(windowEnd('2026-12-20')).toBe('2027-01-30');
  });

  it('labels the window as the stamped renders do', () => {
    expect(windowLabel('2026-12-20')).toBe('20 Dec – 24 Jan');
    expect(windowLabel('2027-01-31')).toBe('31 Jan – 7 Mar');
    expect(emptyWindowNote('Production', '2027-01-31')).toBe('Production has nothing scheduled in Rock from 31 Jan to 7 Mar.');
  });

  it('says N open or All filled', () => {
    expect(openNote(0)).toBe('All filled');
    expect(openNote(1)).toBe('1 open');
    expect(openNote(4)).toBe('4 open');
  });
});

describe('landing team', () => {
  const teams = [team(1, 'Welcome'), team(2, 'Production'), team(3, 'Welcome', { campus: 'BNE' })];

  it('is the team of the next upcoming assignment that is not declined', () => {
    const mine = [
      assignment({ date: '2026-12-13', service: 'S', role: 'r', team: 'Welcome' }),
      assignment({ date: '2026-12-21', service: 'S', role: 'r', team: 'Welcome', status: 'declined' }),
      assignment({ date: '2026-12-27', service: 'S', role: 'r', team: 'production' }),
    ];
    expect(nextAssignmentTeam(teams, mine, '2026-12-20')?.groupId).toBe(2);
  });

  it('prefers the team on the assignment campus when two teams share a name', () => {
    const mine = [assignment({ date: '2026-12-27', service: 'S', role: 'r', team: 'Welcome', campus: 'BNE' })];
    expect(nextAssignmentTeam(teams, mine, '2026-12-20')?.groupId).toBe(3);
  });

  it('skips an assignment on a team the viewer cannot read', () => {
    const mine = [
      assignment({ date: '2026-12-21', service: 'S', role: 'r', team: 'Unknown' }),
      assignment({ date: '2026-12-28', service: 'S', role: 'r', team: 'Production' }),
    ];
    expect(nextAssignmentTeam(teams, mine, '2026-12-20')?.groupId).toBe(2);
  });

  it('falls back to the first own team alphabetically, then to the first team', () => {
    expect(defaultTeam([team(1, 'Worship'), team(2, 'Audio')])?.groupId).toBe(2);
    expect(defaultTeam([team(1, 'Kids', { via: 'staff' }), team(2, 'Welcome')])?.groupId).toBe(2);
    expect(defaultTeam([team(1, 'Worship', { via: 'staff' }), team(2, 'Audio', { via: 'staff' })])?.groupId).toBe(2);
    expect(defaultTeam([])).toBeNull();
  });

  it('lands staff with no team of their own on the first team at their campus', () => {
    expect(landing(staffScope(), [], '2026-12-20', 'MNL')).toEqual({ campus: 'MNL', groupId: 14 });
  });

  it('lands a volunteer on their home campus first when no assignment decides', () => {
    const scope = { ...volunteerScope(), teams: [team(1, 'Welcome', { campus: 'BNE' }), team(2, 'Production')], campuses: ['BNE' as const, 'MNL' as const] };
    expect(landing(scope, [], '2026-12-20', 'MNL')).toEqual({ campus: 'MNL', groupId: 2 });
    expect(landing(scope, [], '2026-12-20', null)).toEqual({ campus: 'BNE', groupId: 1 });
  });
});

describe('Team select groups', () => {
  it('lists staff the teams per campus under "<Campus> teams", alphabetically', () => {
    const groups = teamGroups([team(1, 'Worship'), team(2, 'Audio'), team(3, 'Welcome', { campus: 'BNE' })], true);
    expect(groups.map((g) => [g.label, g.teams.map((t) => t.name)])).toEqual([
      ['Brisbane teams', ['Welcome']],
      ['Manila teams', ['Audio', 'Worship']],
    ]);
  });

  it('lists everyone else without a group label', () => {
    expect(teamGroups([team(1, 'Worship'), team(2, 'Audio')], false)).toEqual([{ label: null, teams: [team(2, 'Audio'), team(1, 'Worship')] }]);
  });
});
