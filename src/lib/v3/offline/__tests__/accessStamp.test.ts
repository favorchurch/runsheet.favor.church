import type { AuthAccess, AuthUser } from '@/types/AuthUser';
import { viewerStamp } from '../accessStamp';

const access: AuthAccess = {
  campusIds: [1, 2],
  connectLeaderGroupIds: [],
  regionalLeaderSections: [],
  clusterHeadSections: [],
  departmentHeadSections: [],
  runsheetCampuses: ['MNL', 'BNE'],
  runsheetEditCampuses: ['MNL'],
  teamRunsheetCampuses: ['MNL'],
  kidsTeamCampuses: ['MNL'],
  growTeamCampuses: ['MNL'],
};

const user = (over: Partial<AuthUser> = {}): AuthUser => ({
  contact: { id: 4021, campusId: 1 },
  rolesMap: { editor: ['900', '901'], rosteredViewer: ['MNL:2026-12-27:09:00:00', 'MNL:2027-01-03:09:00:00'] },
  access,
  ...over,
});

const withAccess = (over: Partial<AuthAccess>) => user({ access: { ...access, ...over } });

describe('viewerStamp', () => {
  it('is a digest that shows nothing of the access behind it', () => {
    const stamp = viewerStamp(user())!;
    expect(stamp).toMatch(/^[A-Za-z0-9_-]{10}\.[A-Za-z0-9_-]{43}$/);
    expect(viewerStamp(user())).toBe(stamp);
  });

  it('starts with a part that only another person changes', () => {
    const person = (who: AuthUser) => viewerStamp(who)!.split('.')[0];
    expect(person(withAccess({ runsheetCampuses: [] }))).toBe(person(user()));
    expect(person(user({ contact: { id: 4022, campusId: 1 } }))).not.toBe(person(user()));
  });

  it('does not depend on the order of keys or lists, or on profile details', () => {
    const reordered: AuthUser = {
      email: 'someone@example.com',
      access: { ...access, runsheetCampuses: ['BNE', 'MNL'], campusIds: [2, 1] },
      rolesMap: { rosteredViewer: ['MNL:2027-01-03:09:00:00', 'MNL:2026-12-27:09:00:00'], editor: ['901', '900'] },
      contact: { campusId: 1, id: 4021, firstName: 'Mara' },
    };
    expect(viewerStamp(reordered)).toBe(viewerStamp(user()));
  });

  it.each<[string, AuthUser]>([
    ['another person', user({ contact: { id: 4022, campusId: 1 } })],
    ['another home campus', user({ contact: { id: 4021, campusId: 2 } })],
    ['a lost view campus', withAccess({ runsheetCampuses: ['MNL'] })],
    ['a lost edit campus', withAccess({ runsheetEditCampuses: [] })],
    ['a lost team side', withAccess({ teamRunsheetCampuses: [] })],
    ['a lost Kids team', withAccess({ kidsTeamCampuses: [] })],
    ['a lost Grow team', withAccess({ growTeamCampuses: [] })],
    ['a new staff home campus', withAccess({ staffHomeCampus: 'BNE' })],
    ['a lost group', user({ rolesMap: { ...user().rolesMap, editor: ['900'] } })],
    ['a lost role', user({ rolesMap: { rosteredViewer: user().rolesMap!.rosteredViewer } })],
    ['a lost rostered key', user({ rolesMap: { ...user().rolesMap, rosteredViewer: ['MNL:2026-12-27:09:00:00'] } })],
    ['a failed roster lookup', user({ rosterLookupFailed: true })],
    ['a lost Ministry Team membership', user({ isMinistryTeamVolunteer: true })],
  ])('changes with %s', (_name, changed) => {
    expect(viewerStamp(changed)).not.toBe(viewerStamp(user()));
  });

  it('is null without a Rock person', () => {
    expect(viewerStamp(null)).toBeNull();
    expect(viewerStamp(undefined)).toBeNull();
    expect(viewerStamp({ rolesMap: { viewer: ['1'] } })).toBeNull();
  });
});
