import {
  addMonths,
  applyResult,
  clockLabel,
  dateParts,
  filterRoster,
  groupByMonth,
  homeServing,
  isFiltered,
  longDate,
  monthCells,
  monthLabel,
  placeLabel,
  roleLine,
  serviceName,
  serviceTitle,
  sheetDate,
  shortDate,
} from '../model';
import { assignment, FIXTURE_TODAY, volunteerAssignments } from '../fixtureData';

describe('date and time labels', () => {
  it('reads campus-local dates without the browser time zone', () => {
    expect(longDate('2026-12-13')).toBe('Sunday 13 December');
    expect(sheetDate('2026-12-24')).toBe('Thu 24 December');
    expect(shortDate('2026-12-18')).toBe('Fri 18 Dec');
    expect(dateParts('2027-01-03', '2027-01-03')).toMatchObject({ weekdayShort: 'Sun', day: 3, monthShort: 'Jan', isToday: true });
    expect(dateParts('2027-01-03', '2027-01-04').isToday).toBe(false);
  });

  it('formats 24h clock strings as 12h labels', () => {
    expect(clockLabel('09:00')).toBe('9:00 AM');
    expect(clockLabel('00:15')).toBe('12:15 AM');
    expect(clockLabel('12:00')).toBe('12:00 PM');
    expect(clockLabel('18:30:00')).toBe('6:30 PM');
    expect(clockLabel(null)).toBe('');
    expect(clockLabel('25:00')).toBe('');
    expect(clockLabel('soon')).toBe('');
  });

  it('drops a trailing time from Rock schedule names and shows the start time once', () => {
    expect(serviceName({ service: 'MNL Crowne 11:30AM' })).toBe('MNL Crowne');
    expect(serviceName({ service: 'Sunday Service' })).toBe('Sunday Service');
    expect(serviceName({ service: '9AM' })).toBe('9AM');
    expect(serviceTitle({ service: 'MNL Crowne 11:30AM', startTime: '11:30' })).toBe('MNL Crowne · 11:30 AM');
    expect(serviceTitle({ service: 'Kids Church', startTime: null })).toBe('Kids Church');
  });

  it('builds role and place lines from what Rock has', () => {
    expect(roleLine({ role: 'FOH Engineer', team: 'Audio' })).toBe('FOH Engineer · Audio');
    expect(placeLabel({ place: 'Main Auditorium', campus: 'MNL' })).toBe('Main Auditorium, Manila');
    expect(placeLabel({ place: null, campus: 'BNE' })).toBe('Brisbane');
    expect(placeLabel({ place: null, campus: null })).toBe('');
  });
});

describe('homeServing', () => {
  it('takes the first upcoming assignment that is not declined as next, and splits the rest', () => {
    const list = volunteerAssignments();
    const s = homeServing(list, FIXTURE_TODAY);
    expect(s.next?.attendanceId).toBe(101);
    expect(s.needsResponse.map((a) => a.attendanceId)).toEqual([102, 103, 104]);
    expect(s.comingUp.map((a) => a.attendanceId)).toEqual([106, 107]);
    expect(s.total).toBe(7);
  });

  it('skips past and declined assignments for next', () => {
    const past = assignment({ date: '2026-12-12', service: 'Past', role: 'r', team: 't', status: 'needs-response' });
    const declined = assignment({ date: '2026-12-13', service: 'D', role: 'r', team: 't', status: 'declined' });
    const pending = assignment({ date: '2026-12-14', service: 'P', role: 'r', team: 't', status: 'needs-response' });
    const s = homeServing([past, declined, pending], '2026-12-13');
    expect(s.next).toBe(pending);
    expect(s.needsResponse).toEqual([]);
    expect(s.total).toBe(2);
  });

  it('has no next when nothing is upcoming', () => {
    expect(homeServing([], FIXTURE_TODAY)).toEqual({ next: null, needsResponse: [], failed: [], comingUp: [], total: 0 });
  });
});

describe('month grid', () => {
  it('pads to Sunday-first weeks', () => {
    const cells = monthCells('2026-12');
    expect(cells.slice(0, 3)).toEqual([null, null, '2026-12-01']);
    expect(cells).toHaveLength(35);
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(cells[cells.length - 1]).toBeNull();
    expect(monthCells('2027-02').filter(Boolean)).toHaveLength(28);
  });

  it('moves across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(monthLabel('2027-01')).toBe('January 2027');
  });
});

describe('filterRoster', () => {
  const list = volunteerAssignments();
  const past = assignment({ date: '2026-12-06', service: 'Past', role: 'r', team: 't' });

  it('shows upcoming assignments by default', () => {
    const shown = filterRoster([past, ...list], { status: 'all', day: null }, FIXTURE_TODAY);
    expect(shown).toHaveLength(7);
    expect(shown).not.toContain(past);
  });

  it('a tapped day shows that day, past days included', () => {
    expect(filterRoster([past, ...list], { status: 'all', day: '2026-12-06' }, FIXTURE_TODAY)).toEqual([past]);
  });

  it('narrows by status and combines with the day', () => {
    expect(filterRoster(list, { status: 'declined', day: null }, FIXTURE_TODAY).map((a) => a.attendanceId)).toEqual([105]);
    expect(filterRoster(list, { status: 'declined', day: '2026-12-18' }, FIXTURE_TODAY)).toEqual([]);
    expect(isFiltered({ status: 'all', day: null })).toBe(false);
    expect(isFiltered({ status: 'all', day: '2026-12-18' })).toBe(true);
    expect(isFiltered({ status: 'confirmed', day: null })).toBe(true);
  });

  it('groups by month in order', () => {
    expect(groupByMonth(list).map((g) => [g.month, g.items.length])).toEqual([
      ['2026-12', 5],
      ['2027-01', 2],
    ]);
  });
});

describe('responses', () => {
  const a = assignment({ date: '2026-12-20', service: 'S', role: 'r', team: 't', status: 'needs-response' });

  it('moves only to the status Rock read back', () => {
    expect(applyResult(a, { success: true, status: 'confirmed', declineReasonId: null }).status).toBe('confirmed');
    expect(applyResult(a, { success: false, status: 'needs-response', declineReasonId: null }).status).toBe('needs-response');
    expect(applyResult(a, { success: false, status: 'declined', declineReasonId: 3 })).toMatchObject({
      status: 'declined',
      declineReasonId: 3,
    });
  });

  it('keeps the previous status when Rock gave no read-back', () => {
    expect(applyResult(a, { success: false, status: null, declineReasonId: null })).toBe(a);
  });

});
