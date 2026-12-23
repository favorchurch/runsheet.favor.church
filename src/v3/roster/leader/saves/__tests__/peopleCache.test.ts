import type { PickerResult } from '@/lib/v3/roster/leader/leaderTypes';
import { PRODUCTION } from '../../fixtureData';
import { borrowedPeople, markPeople, type MarkChange, type PeopleEntry } from '../peopleCache';
import { at, DAY, MIGS } from '../__fixtures__/fake';

const camera2 = at('Camera 2').place;
const screens = at('Screens').place;
const later = at('Screens', '16:00').place;

const candidate = (over: object = {}) => ({
  ...MIGS,
  campus: 'MNL' as const,
  source: 'team-member' as const,
  roles: [],
  blackout: null,
  unassignable: false,
  unassignableReason: null,
  conflicts: [],
  ...over,
});

const entry = (place = camera2, over: object = {}): PeopleEntry => ({
  groupId: PRODUCTION.groupId,
  locationId: place.locationId,
  scheduleId: place.scheduleId,
  date: DAY,
  query: '',
  readAt: 1,
  result: {
    team: PRODUCTION,
    position: { locationId: place.locationId, name: place.position },
    occurrence: {
      scheduleId: place.scheduleId,
      service: place.service,
      date: DAY,
      startTime: place.startTime,
      endTime: place.endTime ?? null,
      timeZone: PRODUCTION.timeZone,
    },
    query: '',
    candidates: [candidate(over)],
    truncated: false,
    degraded: [],
  } as PickerResult,
});

const change = (type: MarkChange['type'], place: typeof camera2): MarkChange => ({ type, place, personId: MIGS.personId, attendanceId: 77, team: PRODUCTION });
const only = (result: PickerResult) => result.candidates[0];

describe('marks on a kept people list', () => {
  it('marks the person as already assigned in the cell they were added to', () => {
    expect(only(markPeople(entry(), [change('add', camera2)]))).toMatchObject({ unassignableReason: 'already-assigned', conflicts: [] });
  });

  it('marks a conflict for a service that clashes, and none for one that does not', () => {
    expect(only(markPeople(entry(), [change('add', screens)])).conflicts).toEqual([
      expect.objectContaining({ attendanceId: 77, role: 'Screens', sameService: true, sameTeam: true }),
    ]);
    expect(only(markPeople(entry(), [change('add', later)])).conflicts).toEqual([]);
  });

  it('takes both marks off again when the assignment is removed', () => {
    const marked = { ...entry(), result: markPeople(entry(), [change('add', screens)]) };
    expect(only(markPeople(marked, [change('remove', screens)])).conflicts).toEqual([]);
    const held = entry(camera2, { unassignable: true, unassignableReason: 'already-assigned' });
    expect(only(markPeople(held, [change('remove', camera2)]))).toMatchObject({ unassignable: false, unassignableReason: null });
  });

  it('leaves a list alone for another date or another person', () => {
    const list = entry();
    expect(markPeople(list, [{ ...change('add', screens), personId: 1 }])).toBe(list.result);
    expect(markPeople(list, [{ ...change('add', screens), place: { ...screens, date: '2026-12-27' } }])).toBe(list.result);
  });

  it('lends the team’s names to another cell without that cell’s marks, keeping a blackout for the same date only', () => {
    const held = entry(camera2, { blackout: { reason: 'Away' }, unassignable: true, unassignableReason: 'blackout', conflicts: [{}] });
    const key = { groupId: PRODUCTION.groupId, locationId: screens.locationId, scheduleId: screens.scheduleId, date: DAY, query: '' };
    expect(only(borrowedPeople([held], key)!)).toMatchObject({ blackout: { reason: 'Away' }, conflicts: [] });
    expect(only(borrowedPeople([held], { ...key, date: '2026-12-27' })!)).toMatchObject({ blackout: null, unassignable: false });
    expect(borrowedPeople([held], { ...key, groupId: 999 })).toBeNull();
    expect(borrowedPeople([held], { ...key, query: 'mi' })).toBeNull();
  });
});
