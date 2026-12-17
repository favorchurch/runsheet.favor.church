import { eventAccessFacts, eventPermissions, NO_EVENT_PERMISSIONS } from '@/lib/eventPermissions';
import type { AuthUser } from '@/types/AuthUser';
import { eventAccess } from '@/v3/events/access';

/**
 * The one event permission rule, called as eventPermissions(eventAccessFacts(user)) by the classic
 * RunsheetManager and (through access.ts) by the V3 pages. EventSuggestions.test renders
 * RunsheetManager for the Grow editor case.
 */
const user = (roles: string[], access: Record<string, unknown>, campusId?: number | null) =>
  ({
    rolesMap: Object.fromEntries(roles.map((role) => [role, [`${role}-1`]])),
    access,
    ...(campusId !== undefined ? { contact: { campusId } } : {}),
  }) as unknown as AuthUser;

const MNL_ID = 1;

describe('eventPermissions', () => {
  it.each([
    [
      'full editor, one campus',
      user(['editor', 'viewer'], { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], campusIds: [MNL_ID] }, MNL_ID),
      { suggestCampuses: [], reviewCampuses: ['MNL'], canCreateEvent: true, createScope: ['MNL'], homeCampus: 'MNL' },
    ],
    [
      'full editor, global access',
      user(['editor', 'viewer'], { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] }, null),
      { suggestCampuses: [], reviewCampuses: ['MNL', 'BNE', 'SEL'], canCreateEvent: true, createScope: ['ALL'], homeCampus: null },
    ],
    [
      'full editor, global view with one edit campus',
      user(['editor', 'viewer'], { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['BNE'] }, null),
      { suggestCampuses: [], reviewCampuses: ['BNE'], canCreateEvent: true, createScope: ['BNE'], homeCampus: null },
    ],
    [
      'full editor with no edit campus',
      user(['editor'], { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] }, MNL_ID),
      { suggestCampuses: [], reviewCampuses: [], canCreateEvent: false, createScope: [], homeCampus: 'MNL' },
    ],
    [
      'Grow editor',
      user(['growEditor'], { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], campusIds: [MNL_ID] }, MNL_ID),
      { suggestCampuses: ['MNL'], reviewCampuses: [], canCreateEvent: false, createScope: ['MNL'], homeCampus: 'MNL' },
    ],
    [
      'viewer',
      user(['viewer'], { runsheetCampuses: ['MNL'], campusIds: [MNL_ID] }, MNL_ID),
      { suggestCampuses: ['MNL'], reviewCampuses: [], canCreateEvent: false, createScope: [], homeCampus: 'MNL' },
    ],
    [
      'viewer, global access',
      user(['viewer'], { runsheetCampuses: ['ALL'] }, null),
      { suggestCampuses: ['MNL', 'BNE', 'SEL'], reviewCampuses: [], canCreateEvent: false, createScope: [], homeCampus: null },
    ],
    [
      'viewer with no campus scope',
      user(['viewer'], {}, null),
      { suggestCampuses: [], reviewCampuses: [], canCreateEvent: false, createScope: [], homeCampus: null },
    ],
  ])('%s', (_who, person, expected) => {
    expect(eventPermissions(eventAccessFacts(person))).toEqual(expected);
  });

  it('is the rule the V3 pages read access with', () => {
    expect(eventAccess).toBe(eventAccessFacts);
  });

  it('gives a signed-out person nothing', () => {
    expect(eventPermissions(null)).toBe(NO_EVENT_PERMISSIONS);
    expect(eventPermissions(eventAccessFacts(undefined))).toEqual(NO_EVENT_PERMISSIONS);
  });
});
