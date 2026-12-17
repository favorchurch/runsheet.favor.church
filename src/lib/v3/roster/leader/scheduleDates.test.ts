import { describe, expect, it } from '@jest/globals';
import { excludedDates, hasUnsupportedRecurrence, scheduleClock, scheduleFromRow, scheduleRunDates, scheduleRunsOn, type ScheduleRecord } from './scheduleDates';

const ical = (extra = '', rule = 'RRULE:FREQ=WEEKLY;UNTIL=20270329T000000;BYDAY=SU\r\n') =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTEND:20260816T133000\r\nDTSTART:20260816T113000\r\n${extra}${rule}END:VEVENT\r\nEND:VCALENDAR`;

const schedule = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 557,
  name: 'MNL Crowne 11:30AM',
  isActive: true,
  iCalendarContent: ical(),
  weeklyTimeOfDay: null,
  effectiveStartDate: null,
  effectiveEndDate: null,
  ...over,
});

describe('excludedDates', () => {
  it('reads Rock\'s EXDATE list with its /P1D durations', () => {
    const dates = excludedDates('EXDATE:20260913/P1D,20261129/P1D,20261220/P1D\r\nRRULE:FREQ=WEEKLY');
    expect([...dates].sort()).toEqual(['2026-09-13', '2026-11-29', '2026-12-20']);
  });

  it('reads plain dates, date-times, parameters, several lines and folded lines', () => {
    const text = ['EXDATE:20261213', 'EXDATE;TZID=Asia/Manila:20261220T150000,20261227T150000', 'EXDATE:2027010', ' 3/P1D'].join('\r\n');
    expect([...excludedDates(text)].sort()).toEqual(['2026-12-13', '2026-12-20', '2026-12-27', '2027-01-03']);
  });

  it('is empty without an EXDATE line', () => {
    expect(excludedDates(ical()).size).toBe(0);
    expect(excludedDates(null).size).toBe(0);
  });
});

describe('scheduleRunDates', () => {
  it('lists each Sunday in the window', () => {
    expect(scheduleRunDates(schedule(), '2026-12-01', '2026-12-31')).toEqual(['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27']);
  });

  it('drops excluded dates and keeps the active schedule\'s other dates (#246)', () => {
    const s = schedule({ iCalendarContent: ical('EXDATE:20261213/P1D,20261220/P1D\r\n') });
    expect(scheduleRunDates(s, '2026-12-01', '2026-12-31')).toEqual(['2026-12-06', '2026-12-27']);
    expect(scheduleRunsOn(s, '2026-12-20')).toBe(false);
    expect(scheduleRunsOn(s, '2026-12-27')).toBe(true);
  });

  it('is empty for a switched-off schedule on every date', () => {
    expect(scheduleRunDates(schedule({ isActive: false }), '2026-12-01', '2026-12-31')).toEqual([]);
  });

  it('stops at the effective end date and starts at the effective start date', () => {
    const s = schedule({ effectiveStartDate: '2026-12-10', effectiveEndDate: '2026-12-21' });
    expect(scheduleRunDates(s, '2026-12-01', '2026-12-31')).toEqual(['2026-12-13', '2026-12-20']);
    expect(scheduleRunDates(schedule({ effectiveEndDate: '2026-11-30' }), '2026-12-01', '2026-12-31')).toEqual([]);
  });

  it('follows the rule\'s own UNTIL and reaches past a year without an end', () => {
    expect(scheduleRunDates(schedule(), '2027-03-01', '2027-04-30')).toEqual(['2027-03-07', '2027-03-14', '2027-03-21', '2027-03-28']);
    const open = schedule({ iCalendarContent: ical('', 'RRULE:FREQ=WEEKLY;BYDAY=SU\r\n') });
    expect(scheduleRunDates(open, '2027-09-01', '2027-09-30')).toHaveLength(4);
  });

  it('reads one-off RDATE services', () => {
    const s = schedule({ iCalendarContent: ical('RDATE:20261224T190000\r\n', '') });
    expect(scheduleRunDates(s, '2026-12-20', '2026-12-31')).toEqual(['2026-12-24']);
  });
});

describe('scheduleClock', () => {
  it('reads the campus-local start and end as HH:MM', () => {
    expect(scheduleClock(schedule())).toEqual({ startTime: '11:30', endTime: '13:30' });
  });

  it('falls back to WeeklyTimeOfDay and has no end without DTEND', () => {
    expect(scheduleClock(schedule({ iCalendarContent: '', weeklyTimeOfDay: '09:00:00' }))).toEqual({ startTime: '09:00', endTime: null });
  });
});

describe('scheduleFromRow', () => {
  it('treats only an explicit false as inactive and drops rows without an id', () => {
    expect(scheduleFromRow({ Id: 1, IsActive: false })?.isActive).toBe(false);
    expect(scheduleFromRow({ Id: 1, IsActive: 'False' })?.isActive).toBe(false);
    expect(scheduleFromRow({ Id: 1, IsActive: true })?.isActive).toBe(true);
    expect(scheduleFromRow({ Id: 1 })?.isActive).toBe(true);
    expect(scheduleFromRow({ Name: 'x' })).toBeNull();
  });

  it('keeps the date part of Rock\'s offset date-times', () => {
    expect(scheduleFromRow({ Id: 2, EffectiveEndDate: '2027-03-29T00:00:00+08:00' })?.effectiveEndDate).toBe('2027-03-29');
  });
});

describe('excluded periods', () => {
  it('reads how long an exclusion lasts: days, weeks and hours', () => {
    expect([...excludedDates('EXDATE:20261220/P7D')].sort()).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']);
    expect(excludedDates('EXDATE:20261220/P2W').size).toBe(14);
    expect([...excludedDates('EXDATE:20261230T000000/PT48H')].sort()).toEqual(['2026-12-30', '2026-12-31']);
    expect([...excludedDates('EXDATE:20261231/P2D')].sort()).toEqual(['2026-12-31', '2027-01-01']);
  });

  it('counts a period it cannot read as one day', () => {
    expect([...excludedDates('EXDATE:20261220/PXD,20261227/')].sort()).toEqual(['2026-12-20', '2026-12-27']);
  });

  it('drops every date of a week-long exclusion from a daily schedule', () => {
    const s = schedule({ iCalendarContent: ical('EXDATE:20261220/P7D\r\n', 'RRULE:FREQ=DAILY\r\n') });
    const dates = scheduleRunDates(s, '2026-12-18', '2026-12-29');
    expect(dates).toEqual(['2026-12-18', '2026-12-19', '2026-12-27', '2026-12-28', '2026-12-29']);
  });
});

describe('long-running and unsupported repeat rules', () => {
  const old = (rule: string) => schedule({ iCalendarContent: ical('', rule).replace(/20260816/g, '20130505') });

  it('still expands an open weekly schedule that started more than ten years before the window', () => {
    expect(scheduleRunDates(old('RRULE:FREQ=WEEKLY;BYDAY=SU\r\n'), '2026-12-01', '2026-12-31')).toEqual(['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27']);
  });

  it('keeps an every-other-week schedule\'s phase from its real first date', () => {
    const dates = scheduleRunDates(old('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SU\r\n'), '2026-12-01', '2026-12-31');
    // 2013-05-05 + 14 days at a time: Dec 6 and Dec 20 are on the phase, Dec 13 and Dec 27 are not.
    const weeksSince = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse('2013-05-05T00:00:00Z')) / (7 * 86400000));
    expect(dates.length).toBeGreaterThan(0);
    for (const d of dates) expect(weeksSince(d) % 2).toBe(0);
    expect(dates).toHaveLength(2);
  });

  it('keeps a daily every-third-day phase', () => {
    const dates = scheduleRunDates(old('RRULE:FREQ=DAILY;INTERVAL=3\r\n'), '2026-12-01', '2026-12-10');
    const daysSince = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse('2013-05-05T00:00:00Z')) / 86400000);
    expect(dates.length).toBeGreaterThanOrEqual(3);
    for (const d of dates) expect(daysSince(d) % 3).toBe(0);
  });

  it('does not move a rule that counts from its real first date', () => {
    expect(scheduleRunDates(old('RRULE:FREQ=WEEKLY;COUNT=40;BYDAY=SU\r\n'), '2026-12-01', '2026-12-31')).toEqual([]);
  });

  it('leaves a recent schedule exactly as written', () => {
    expect(scheduleRunDates(schedule(), '2026-12-01', '2026-12-31')).toHaveLength(4);
  });

  it('has no dates for a monthly or yearly rule and says so', () => {
    const monthly = schedule({ iCalendarContent: ical('', 'RRULE:FREQ=MONTHLY;BYDAY=1SU\r\n') });
    expect(hasUnsupportedRecurrence(monthly.iCalendarContent)).toBe(true);
    expect(hasUnsupportedRecurrence(ical('', 'RRULE:FREQ=YEARLY\r\n'))).toBe(true);
    expect(scheduleRunDates(monthly, '2026-08-01', '2026-12-31')).toEqual([]);
  });

  it('does not call weekly, daily or a one-off supported-rule problems', () => {
    expect(hasUnsupportedRecurrence(ical())).toBe(false);
    expect(hasUnsupportedRecurrence(ical('', 'RRULE:FREQ=DAILY\r\n'))).toBe(false);
    expect(hasUnsupportedRecurrence(ical('RDATE:20261224T190000\r\n', ''))).toBe(false);
    expect(hasUnsupportedRecurrence('')).toBe(false);
  });
});
