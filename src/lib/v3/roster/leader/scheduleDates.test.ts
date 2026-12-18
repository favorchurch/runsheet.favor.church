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

  it('has no dates for an hourly rule and says so', () => {
    const hourly = schedule({ iCalendarContent: ical('', 'RRULE:FREQ=HOURLY;INTERVAL=2\r\n') });
    expect(hasUnsupportedRecurrence(hourly.iCalendarContent)).toBe(true);
    expect(scheduleRunDates(hourly, '2026-08-01', '2026-12-31')).toEqual([]);
  });

  it('does not call weekly, daily, monthly, yearly or a one-off a problem', () => {
    expect(hasUnsupportedRecurrence(ical('', 'RRULE:FREQ=MONTHLY;BYDAY=1SU\r\n'))).toBe(false);
    expect(hasUnsupportedRecurrence(ical('', 'RRULE:FREQ=YEARLY\r\n'))).toBe(false);
    expect(hasUnsupportedRecurrence(ical())).toBe(false);
    expect(hasUnsupportedRecurrence(ical('', 'RRULE:FREQ=DAILY\r\n'))).toBe(false);
    expect(hasUnsupportedRecurrence(ical('RDATE:20261224T190000\r\n', ''))).toBe(false);
    expect(hasUnsupportedRecurrence('')).toBe(false);
  });
});

describe('monthly and yearly schedules', () => {
  // DTSTART 2026-08-16 is a Sunday.
  const rule = (r: string, extra = '', dtstart = '20260816') =>
    schedule({ iCalendarContent: ical(extra, `RRULE:${r}\r\n`).replace(/20260816/g, dtstart) });
  const run = (s: ScheduleRecord, from: string, to: string) => scheduleRunDates(s, from, to);

  it('lists the first Sunday of each month and keeps DTSTART itself', () => {
    const s = rule('FREQ=MONTHLY;BYDAY=1SU');
    expect(run(s, '2026-08-01', '2026-12-31')).toEqual(['2026-08-16', '2026-09-06', '2026-10-04', '2026-11-01', '2026-12-06']);
  });

  it('reads an ordinal from the end of the month', () => {
    const s = rule('FREQ=MONTHLY;BYDAY=-1FR');
    expect(run(s, '2026-09-01', '2026-12-31')).toEqual(['2026-09-25', '2026-10-30', '2026-11-27', '2026-12-25']);
  });

  it('lists a day of the month, skips months without it, and counts back from the end', () => {
    expect(run(rule('FREQ=MONTHLY;BYMONTHDAY=31'), '2026-09-01', '2027-01-31')).toEqual(['2026-10-31', '2026-12-31', '2027-01-31']);
    expect(run(rule('FREQ=MONTHLY;BYMONTHDAY=-1'), '2026-09-01', '2026-11-30')).toEqual(['2026-09-30', '2026-10-31', '2026-11-30']);
    expect(run(rule('FREQ=MONTHLY;BYMONTHDAY=1,15'), '2026-10-01', '2026-10-31')).toEqual(['2026-10-01', '2026-10-15']);
  });

  it('repeats DTSTART\'s day of the month when the rule names none', () => {
    expect(run(rule('FREQ=MONTHLY'), '2026-08-01', '2026-11-30')).toEqual(['2026-08-16', '2026-09-16', '2026-10-16', '2026-11-16']);
  });

  it('keeps an every-other-month phase from DTSTART', () => {
    expect(run(rule('FREQ=MONTHLY;INTERVAL=2;BYDAY=3SU'), '2026-08-01', '2027-02-28')).toEqual(['2026-08-16', '2026-10-18', '2026-12-20', '2027-02-21']);
  });

  it('takes the nth position of a weekday set and the intersection of BYDAY and BYMONTHDAY', () => {
    expect(run(rule('FREQ=MONTHLY;BYDAY=SU;BYSETPOS=2'), '2026-09-01', '2026-11-30')).toEqual(['2026-09-13', '2026-10-11', '2026-11-08']);
    // Friday the 13th.
    expect(run(rule('FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13'), '2026-09-01', '2027-03-31')).toEqual(['2026-11-13']);
  });

  it('stops at UNTIL and at COUNT, counting from DTSTART not from the window', () => {
    expect(run(rule('FREQ=MONTHLY;BYDAY=1SU;UNTIL=20261031T000000'), '2026-08-01', '2026-12-31')).toEqual(['2026-08-16', '2026-09-06', '2026-10-04']);
    // UNTIL inside a month cuts that month's later dates.
    expect(run(rule('FREQ=MONTHLY;BYMONTHDAY=1,15;UNTIL=20261010'), '2026-10-01', '2026-12-31')).toEqual(['2026-10-01']);
    expect(run(rule('FREQ=MONTHLY;BYMONTHDAY=1,20;COUNT=3'), '2026-08-01', '2026-12-31')).toEqual(['2026-08-16', '2026-08-20', '2026-09-01']);
    expect(run(rule('FREQ=MONTHLY;BYDAY=1SU;COUNT=3'), '2026-08-01', '2026-12-31')).toEqual(['2026-08-16', '2026-09-06', '2026-10-04']);
    expect(run(rule('FREQ=MONTHLY;BYDAY=1SU;COUNT=3'), '2026-11-01', '2026-12-31')).toEqual([]);
  });

  it('removes excluded dates and honours the effective window and an inactive switch', () => {
    const s = rule('FREQ=MONTHLY;BYDAY=1SU', 'EXDATE:20261004/P1D\r\n');
    expect(run(s, '2026-09-01', '2026-11-30')).toEqual(['2026-09-06', '2026-11-01']);
    expect(scheduleRunsOn(s, '2026-10-04')).toBe(false);
    expect(scheduleRunsOn(s, '2026-11-01')).toBe(true);
    expect(run({ ...s, effectiveEndDate: '2026-09-30' }, '2026-09-01', '2026-11-30')).toEqual(['2026-09-06']);
    expect(run({ ...s, isActive: false }, '2026-09-01', '2026-11-30')).toEqual([]);
  });

  it('reaches a monthly schedule that began many years before the window', () => {
    expect(run(rule('FREQ=MONTHLY;BYDAY=1SU', '', '20130505'), '2026-12-01', '2026-12-31')).toEqual(['2026-12-06']);
  });

  it('adds RDATE dates to a monthly schedule', () => {
    expect(run(rule('FREQ=MONTHLY;BYDAY=1SU', 'RDATE:20261224T190000\r\n'), '2026-12-01', '2026-12-31')).toEqual(['2026-12-06', '2026-12-24']);
  });

  it('lists a yearly schedule on DTSTART\'s date, and on BYMONTH with a day or an ordinal weekday', () => {
    expect(run(rule('FREQ=YEARLY'), '2026-01-01', '2029-12-31')).toEqual(['2026-08-16', '2027-08-16', '2028-08-16', '2029-08-16']);
    expect(run(rule('FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=24'), '2026-01-01', '2028-12-31')).toEqual(['2026-08-16', '2026-12-24', '2027-12-24', '2028-12-24']);
    expect(run(rule('FREQ=YEARLY;BYMONTH=11;BYDAY=4TH'), '2026-09-01', '2027-12-31')).toEqual(['2026-11-26', '2027-11-25']);
    expect(run(rule('FREQ=YEARLY;INTERVAL=2'), '2026-01-01', '2030-12-31')).toEqual(['2026-08-16', '2028-08-16', '2030-08-16']);
  });

  it('reads BYDAY and BYMONTHDAY across the whole year when a yearly rule has no BYMONTH', () => {
    // Every Sunday of the year, not only those in DTSTART's month (August).
    const sundays = run(rule('FREQ=YEARLY;BYDAY=SU'), '2026-12-01', '2027-01-31');
    expect(sundays).toEqual(['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27', '2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31']);
    expect(run(rule('FREQ=YEARLY;BYMONTHDAY=1'), '2026-09-01', '2027-02-28')).toEqual(['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01']);
    expect(run(rule('FREQ=YEARLY;BYMONTHDAY=-1'), '2026-10-01', '2027-01-31')).toEqual(['2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31']);
    // Friday the 13th, any month.
    expect(run(rule('FREQ=YEARLY;BYDAY=FR;BYMONTHDAY=13'), '2026-09-01', '2027-12-31')).toEqual(['2026-11-13', '2027-08-13']);
  });

  it('counts a yearly ordinal weekday from the year\'s ends unless BYMONTH makes it month-relative', () => {
    expect(run(rule('FREQ=YEARLY;BYDAY=-1SU'), '2026-09-01', '2028-12-31')).toEqual(['2026-12-27', '2027-12-26', '2028-12-31']);
    expect(run(rule('FREQ=YEARLY;BYDAY=20SU'), '2026-01-01', '2028-12-31')).toEqual(['2026-08-16', '2027-05-16', '2028-05-14']);
    expect(run(rule('FREQ=YEARLY;BYMONTH=12;BYDAY=-1SU'), '2026-09-01', '2027-12-31')).toEqual(['2026-12-27', '2027-12-26']);
  });

  it('applies a yearly BYSETPOS to the whole year\'s dates, and COUNT and UNTIL across the year', () => {
    expect(run(rule('FREQ=YEARLY;BYMONTH=6,12;BYDAY=SU;BYSETPOS=-1'), '2026-01-01', '2027-12-31')).toEqual(['2026-08-16', '2026-12-27', '2027-12-26']);
    expect(run(rule('FREQ=YEARLY;BYDAY=SU;COUNT=3'), '2026-08-01', '2027-12-31')).toEqual(['2026-08-16', '2026-08-23', '2026-08-30']);
    expect(run(rule('FREQ=YEARLY;BYDAY=SU;UNTIL=20261213'), '2026-12-01', '2027-12-31')).toEqual(['2026-12-06', '2026-12-13']);
  });

  it('gates a service date by the year-wide rule: a Sunday outside DTSTART\'s month runs, a Monday does not', () => {
    const s = rule('FREQ=YEARLY;BYDAY=SU');
    expect(scheduleRunsOn(s, '2026-12-20')).toBe(true);
    expect(scheduleRunsOn(s, '2027-03-07')).toBe(true);
    expect(scheduleRunsOn(s, '2026-12-21')).toBe(false);
    expect(scheduleRunsOn(rule('FREQ=YEARLY;BYDAY=SU', 'EXDATE:20261220/P1D\r\n'), '2026-12-20')).toBe(false);
  });

  it('does not list dates before DTSTART', () => {
    expect(run(rule('FREQ=MONTHLY;BYDAY=1SU'), '2026-06-01', '2026-08-31')).toEqual(['2026-08-16']);
  });
});
