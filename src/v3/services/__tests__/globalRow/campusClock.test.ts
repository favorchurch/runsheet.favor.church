/**
 * Issue 543 C: the Services list is read with Global runsheets on the person's own clock. Another campus
 * chosen on the page reads them on its clock: date, time, group and place.
 */
import { buildServiceRow, groupServices } from '@/lib/v3/services/serviceList';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { onCampusClock } from '../../globalRow/campusClock';
import type { ServiceGroupView } from '../../model';

// Sunday 13 December 2026, 9:47 AM Manila.
const NOW = new Date('2026-12-13T09:47:00+08:00');

function list(home: RunsheetCampusCode, titles: string[]): ServiceGroupView[] {
  return groupServices(
    titles.map((title, i) =>
      buildServiceRow({ id: i + 1, title, canEdit: false, session: null, growSchedules: [], now: NOW, clockCampus: home }),
    ),
  );
}

const shape = (groups: ServiceGroupView[]) =>
  groups.map((group) => [group.key, group.services.map((row) => `${row.date} ${row.time} ${row.name}`)]);

const PRAYER = 'Global Prayer Night // December 17, 2026 // 6PM';
const LATE = 'Global Late Prayer // December 19, 2026 // 11PM';
const BNE = 'BNE Kelvin Grove // December 18, 2026 // 6:30PM';
const SEL = 'SEL Night // December 17, 2026 // 8PM';

describe('a Global row on the listed campus', () => {
  it('reads Brisbane time there, two hours on', () => {
    const groups = onCampusClock(list('MNL', [PRAYER]), 'BNE', NOW);
    expect(groups[0].services[0]).toMatchObject({ date: '2026-12-17', time: '8PM', global: { campus: 'BNE', manilaTime: '6PM' } });
  });

  it('reads Seoul time there and takes its place by it', () => {
    const groups = onCampusClock(list('MNL', [PRAYER, 'SEL Night // December 17, 2026 // 6:30PM']), 'SEL', NOW);
    expect(shape(groups)).toEqual([['week', ['2026-12-17 6:30PM SEL Night', '2026-12-17 7PM Global Prayer Night']]]);
    // In Manila it came first.
    expect(shape(list('MNL', [PRAYER, 'SEL Night // December 17, 2026 // 6:30PM']))[0][1][0]).toBe('2026-12-17 6PM Global Prayer Night');
  });

  it('moves to the next day, and to Later, when that day there is past the week', () => {
    // Saturday 19 December 11PM in Manila is Sunday 20 December in Brisbane and Seoul: next week.
    expect(shape(list('MNL', [LATE, BNE]))).toEqual([['week', ['2026-12-18 6:30PM BNE Kelvin Grove', '2026-12-19 11PM Global Late Prayer']]]);
    expect(shape(onCampusClock(list('MNL', [LATE, BNE]), 'BNE', NOW))).toEqual([
      ['week', ['2026-12-18 6:30PM BNE Kelvin Grove']],
      ['later', ['2026-12-20 1AM Global Late Prayer']],
    ]);
    expect(shape(onCampusClock(list('MNL', [LATE, SEL]), 'SEL', NOW))).toEqual([
      ['week', ['2026-12-17 8PM SEL Night']],
      ['later', ['2026-12-20 12AM Global Late Prayer']],
    ]);
  });

  it('comes back to Manila from a Brisbane person’s list', () => {
    const groups = onCampusClock(list('BNE', [LATE]), 'MNL', NOW);
    expect(groups[0]).toMatchObject({ key: 'week', services: [{ date: '2026-12-19', time: '11PM' }] });
  });

  it('leaves the list as it came when every Global row is already on that clock', () => {
    const groups = list('BNE', [PRAYER, BNE]);
    expect(onCampusClock(groups, 'BNE', NOW)).toBe(groups);
    expect(onCampusClock(groups, null, NOW)).toBe(groups);
    const none = list('MNL', [BNE]);
    expect(onCampusClock(none, 'SEL', NOW)).toBe(none);
  });
});
