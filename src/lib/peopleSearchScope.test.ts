import { describe, expect, it } from '@jest/globals';
import { peopleSearchScope } from './peopleSearchScope';
import { ROCK_CAMPUS_CODES } from './rosterAccess';
import { ALL_CAMPUSES, type RunsheetCampusCode } from './runsheetCampus';
import type { ChannelAccessSession } from './runsheetChannelAccess';

const id = (code: RunsheetCampusCode) =>
  Number(Object.keys(ROCK_CAMPUS_CODES).find((key) => ROCK_CAMPUS_CODES[Number(key)] === code));

function session(roles: string[], view: string[], edit: string[], campusId?: number | null): ChannelAccessSession {
  return {
    rolesMap: Object.fromEntries(roles.map((role) => [role, ['7001']])),
    ...(campusId === undefined ? {} : { contact: { campusId } }),
    access: { runsheetCampuses: view, runsheetEditCampuses: edit },
  };
}

describe('peopleSearchScope', () => {
  it.each<[string, ChannelAccessSession, RunsheetCampusCode[]]>([
    ['a one-campus editor', session(['editor'], ['BNE'], ['BNE'], id('BNE')), ['BNE']],
    ['an editor holding edit scope on a campus other than home', session(['editor'], ['BNE'], ['BNE', 'MNL'], id('BNE')), ['BNE']],
    ['a Global viewer with explicit edit on two campuses', session(['editor'], [ALL_CAMPUSES], ['MNL', 'BNE']), ['MNL', 'BNE']],
    ['a Global viewer who edits one campus', session(['editor'], [ALL_CAMPUSES], ['SEL'], id('MNL')), ['SEL']],
    ['a Grow-only editor', session(['growEditor'], ['MNL'], [], id('MNL')), ['MNL']],
    ['a Grow-only editor outside Manila', session(['growEditor'], ['BNE'], [], id('BNE')), []],
    ['a full editor whose home campus is unknown', session(['editor'], ['MNL'], ['MNL'], null), []],
    ['an editor with an empty edit scope', session(['editor'], ['MNL'], [], id('MNL')), []],
    ['a viewer', session(['viewer'], ['MNL'], [], id('MNL')), []],
    ['a Global viewer', session(['viewer'], [ALL_CAMPUSES], [ALL_CAMPUSES]), []],
  ])('limits %s', (_label, principal, campuses) => {
    expect(peopleSearchScope(principal)).toEqual(campuses.map(id));
  });

  it('does not limit a Global editor', () => {
    expect(peopleSearchScope(session(['editor'], [ALL_CAMPUSES], [ALL_CAMPUSES]))).toBe(ALL_CAMPUSES);
  });

  it.each([null, undefined])('gives nobody for a %s session', (principal) => {
    expect(peopleSearchScope(principal)).toEqual([]);
  });
});
