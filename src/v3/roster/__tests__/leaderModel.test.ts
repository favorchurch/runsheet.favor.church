import type { GridOccurrence, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import { fixtureGrid, PRODUCTION } from '../leader/fixtureData';
import {
  anchorFor,
  campusAssignments,
  campusTeams,
  cellName,
  dateOption,
  dayLabel,
  gapNote,
  gridWindow,
  memberDuties,
  rosterPeople,
  shownDates,
  startDate,
  startOptions,
  timeLabel,
} from '../leader/leaderModel';

const TODAY = '2026-12-13';

function occurrence(over: Partial<GridOccurrence> & Pick<GridOccurrence, 'scheduleId' | 'date'>): GridOccurrence {
  return {
    key: `${over.scheduleId}:${over.date}`,
    service: 'Sunday AM',
    startTime: '09:00',
    endTime: null,
    timeZone: 'Asia/Manila',
    cells: [],
    gapCount: 0,
    ...over,
  };
}

describe('leader date rules', () => {
  it('reads four weeks back and six weeks past the last date on offer, inside the 400-day limit', () => {
    expect(gridWindow(TODAY)).toEqual({ from: '2026-11-15', to: '2027-04-17' });
  });

  it('offers today and later, up to twelve weeks ahead', () => {
    const dates = ['2026-12-06', '2026-12-13', '2026-12-20', '2027-03-07', '2027-03-14'];
    expect(startOptions(dates, TODAY)).toEqual(['2026-12-13', '2026-12-20', '2027-03-07']);
  });

  it('keeps a chosen start that is still offered and falls back to the first upcoming date', () => {
    expect(startDate(['2026-12-20', '2026-12-27'], '2026-12-27')).toBe('2026-12-27');
    expect(startDate(['2026-12-20', '2026-12-27'], '2026-12-06')).toBe('2026-12-20');
    expect(startDate(['2026-12-20'], null)).toBe('2026-12-20');
    expect(startDate([], '2026-12-20')).toBeNull();
  });

  it('shows six weeks from the start, and Past adds only the history before today', () => {
    const dates = ['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20', '2027-01-24', '2027-01-31'];
    expect(shownDates(dates, TODAY, '2026-12-20', false)).toEqual([
      { date: '2026-12-20', past: false },
      { date: '2027-01-24', past: false },
    ]);
    // Past never brings back 13 Dec: it is upcoming, only skipped by the chosen start.
    expect(shownDates(dates, TODAY, '2026-12-20', true).map((d) => [d.date, d.past])).toEqual([
      ['2026-11-29', true],
      ['2026-12-06', true],
      ['2026-12-20', false],
      ['2027-01-24', false],
    ]);
    expect(shownDates(dates, TODAY, null, true).map((d) => d.date)).toEqual(['2026-11-29', '2026-12-06']);
  });

  it('labels dates, times and gaps in the leader views', () => {
    expect(dayLabel('2026-12-20')).toBe('Sun 20 Dec');
    expect(dateOption('2026-12-20')).toBe('20 Dec');
    expect(dateOption('2027-01-03')).toBe('3 Jan');
    expect(timeLabel({ startTime: '16:00', service: 'Sunday PM' })).toBe('4PM');
    expect(timeLabel({ startTime: null, service: 'Prayer Night' })).toBe('Prayer Night');
    expect([gapNote(0), gapNote(1), gapNote(3)]).toEqual(['All filled', '1 gap', '3 gaps']);
  });
});

describe('campus scope', () => {
  const brisbane = { ...PRODUCTION, groupId: 2, campus: 'BNE' as const };
  const roaming = { ...PRODUCTION, groupId: 3, campus: null };

  it('lists a campus’s teams, and a team with no campus under every campus', () => {
    expect(campusTeams([PRODUCTION, brisbane, roaming], 'BNE').map((t) => t.groupId)).toEqual([2, 3]);
    expect(campusTeams([PRODUCTION, brisbane, roaming], 'MNL').map((t) => t.groupId)).toEqual([1, 3]);
  });

  it('scopes personal assignments to the chosen campus without hiding any campus the leader does not lead', () => {
    const a = (attendanceId: number, campus: MyAssignment['campus']) => ({ attendanceId, campus }) as MyAssignment;
    const list = [a(1, 'MNL'), a(2, 'BNE'), a(3, 'SEL'), a(4, null)];
    expect(campusAssignments(list, 'BNE', ['MNL', 'BNE']).map((x) => x.attendanceId)).toEqual([2, 3, 4]);
    expect(campusAssignments(list, 'MNL', ['MNL']).map((x) => x.attendanceId)).toEqual([1, 2, 3, 4]);
  });
});

describe('Member schedule rules', () => {
  const grid = fixtureGrid(PRODUCTION);

  it('keeps simultaneous duties, ordered by time, then service, then position', () => {
    const occupant = (attendanceId: number) => ({ attendanceId, personId: 7, name: 'Ana', status: 'confirmed' as const, declineReasonId: null });
    const sameTime: Pick<TeamGrid, 'occurrences' | 'positions'> = {
      positions: [
        { locationId: 1, name: 'Camera 1', scheduleIds: [1, 2] },
        { locationId: 2, name: 'Audio', scheduleIds: [1, 2] },
      ],
      occurrences: [
        occurrence({ scheduleId: 1, date: '2026-12-20', cells: [{ locationId: 2, occupants: [occupant(11)], gap: false }] }),
        occurrence({
          scheduleId: 2,
          date: '2026-12-20',
          service: 'Kids AM',
          cells: [
            { locationId: 1, occupants: [occupant(21)], gap: false },
            { locationId: 2, occupants: [occupant(22)], gap: false },
          ],
        }),
      ],
    };
    expect(memberDuties(sameTime, 7, '2026-12-20').map((d) => d.occupant.attendanceId)).toEqual([11, 21, 22]);
    expect(memberDuties(sameTime, 7, '2026-12-27')).toEqual([]);
    expect(memberDuties(sameTime, 8, '2026-12-20')).toEqual([]);
  });

  it('lists team members first, then scheduled guests by name, each once', () => {
    const people = rosterPeople(grid, [
      { personId: 105, name: 'Paolo Reyes' },
      { personId: 101, name: 'Bea Villanueva' },
      { personId: 105, name: 'Paolo Reyes' },
    ]);
    expect(people.slice(0, 2).map((p) => p.personId)).toEqual([105, 101]);
    const guests = people.slice(2).map((p) => p.name);
    expect(guests).toEqual([...guests].sort((x, y) => x.localeCompare(y)));
    expect(new Set(people.map((p) => p.personId)).size).toBe(people.length);
    expect(people.map((p) => p.name)).toContain('Liza Ramos');
    expect(rosterPeople(null, [])).toEqual([]);
  });

  it('takes a guest’s picture from an entry already on the grid, not from an earlier one still on its way', () => {
    const guest = (over: object) => ({ attendanceId: 1, personId: 999, name: 'Gina Guest', status: 'needs-response' as const, declineReasonId: null, ...over });
    const pending = guest({ attendanceId: -1, hasPhoto: false, photoPlace: 'picker' });
    const confirmed = guest({ hasPhoto: true });
    const withBoth = { occurrences: [{ ...grid.occurrences[0], cells: [{ locationId: 100, occupants: [pending], gap: false }, { locationId: 101, occupants: [confirmed], gap: false }] }] };
    expect(rosterPeople(withBoth, [])).toEqual([{ personId: 999, name: 'Gina Guest', hasPhoto: true }]);
  });

  it('anchors a date’s people read on its first rostered cell', () => {
    expect(anchorFor(grid, '2026-12-20')).toEqual({ scheduleId: 11, locationId: 100 });
    expect(anchorFor(grid, '2026-12-21')).toBeNull();
  });

  it('names a cell by position, date, service and everyone in it', () => {
    const o = grid.occurrences.find((x) => x.date === '2026-12-20' && x.startTime === '09:00') as GridOccurrence;
    const camera1 = grid.positions[1];
    const cell = o.cells.find((c) => c.locationId === camera1.locationId);
    expect(cellName(camera1, o, cell!)).toBe(
      'Edit Camera 1, Sun 20 Dec, Sunday AM 9AM, Jun Dela Cruz, Pending; Carlo Mendoza, Accepted',
    );
    expect(cellName(camera1, o, { locationId: 1, occupants: [], gap: true })).toMatch(/, Open$/);
  });
});
