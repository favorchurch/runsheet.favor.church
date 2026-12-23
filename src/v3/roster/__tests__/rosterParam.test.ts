import { parseRoster, sameRoster, withRoster } from '../leader/rosterParam';

describe('rosterParam (issue 358)', () => {
  it('reads a tab with its picks, and nothing for My roster or an unknown tab', () => {
    expect(parseRoster('?view=member&campus=mnl&team=12&start=2026-12-20&person=7')).toEqual({ view: 'member', campus: 'MNL', team: 12, start: '2026-12-20', person: 7 });
    expect(parseRoster('?view=team&person=7&team=x&start=soon')).toEqual({ view: 'team' });
    expect(parseRoster('')).toEqual({ view: 'mine' });
    expect(parseRoster('?view=admin&team=3')).toEqual({ view: 'mine' });
  });

  it('writes the place and keeps every other param', () => {
    expect(withRoster('?x=1&view=team&team=3', { view: 'member', team: 4, person: 9 })).toBe('?x=1&view=member&team=4&person=9');
    expect(withRoster('?x=1&view=team&team=3', { view: 'mine' })).toBe('?x=1');
    expect(withRoster('', { view: 'team', team: 4, person: 9 })).toBe('?view=team&team=4');
  });

  it('compares places', () => {
    expect(sameRoster({ view: 'team', team: 1 }, { view: 'team', team: 1 })).toBe(true);
    expect(sameRoster({ view: 'team', team: 1 }, { view: 'member', team: 1 })).toBe(false);
  });
});
