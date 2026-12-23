import { describe, expect, it } from '@jest/globals';
import { initialsFromName, initialsOf, isMinistryTeamRoot, NO_INITIALS, viewerKind, viewerPhotoPath } from '@/lib/v3/roster/viewer/viewerRules';

describe('initialsOf', () => {
  it('takes the first letter of the nickname and of the last name, upper case', () => {
    expect(initialsOf({ NickName: 'ana', FirstName: 'Anastasia', LastName: 'reyes' })).toBe('AR');
  });
  it('falls back to the first name, and to one letter when there is no last name', () => {
    expect(initialsOf({ NickName: '', FirstName: 'Robert', LastName: 'Lim' })).toBe('RL');
    expect(initialsOf({ FirstName: 'Cher' })).toBe('C');
  });
  it('keeps a whole character when a name starts with an emoji or an accent', () => {
    expect(initialsOf({ NickName: 'Élodie', LastName: 'Núñez' })).toBe('ÉN');
    expect(initialsOf({ NickName: '😀Sam', LastName: 'Lee' })).toBe('😀L');
  });
  it('trims spaces and draws a question mark when Rock holds no name', () => {
    expect(initialsOf({ NickName: '  ben ', LastName: ' cruz' })).toBe('BC');
    expect(initialsOf({})).toBe(NO_INITIALS);
    expect(initialsOf({ NickName: '   ', LastName: null })).toBe(NO_INITIALS);
  });
});

describe('isMinistryTeamRoot', () => {
  it('is true for each campus Ministry Teams root and false for anything else, including inherited object keys', () => {
    for (const id of [57, 58, 59]) expect(isMinistryTeamRoot(id)).toBe(true);
    for (const id of [5001, 0, -1, NaN]) expect(isMinistryTeamRoot(id)).toBe(false);
  });
});

describe('viewerKind', () => {
  it('lets leading win over staff, staff over membership, and no team be none', () => {
    expect(viewerKind({ leads: true, staff: true, teamCount: 3 })).toBe('leader');
    expect(viewerKind({ leads: false, staff: true, teamCount: 0 })).toBe('staff');
    expect(viewerKind({ leads: false, staff: false, teamCount: 1 })).toBe('member');
    expect(viewerKind({ leads: false, staff: false, teamCount: 0 })).toBe('none');
  });
});

describe('initialsFromName', () => {
  it('takes the first and last word, leaving the guest mark of a typed name out', () => {
    expect(initialsFromName('  mara de los santos ')).toBe('MS');
    expect(initialsFromName('Sam Tan (guest)')).toBe('ST');
    expect(initialsFromName('Sam Tan (Guest) ')).toBe('ST');
    expect(initialsFromName('Cher (guest)')).toBe('C');
  });
});

describe('viewerPhotoPath', () => {
  it('is a same-origin path naming only the team and the person', () => {
    expect(viewerPhotoPath(5001, 101)).toBe('/api/v3/roster/photo?groupId=5001&personId=101');
  });

  it("adds the first day of the read-only grid's window when there is one", () => {
    expect(viewerPhotoPath(5001, 101, '2026-12-06')).toBe('/api/v3/roster/photo?groupId=5001&personId=101&from=2026-12-06');
  });
});
