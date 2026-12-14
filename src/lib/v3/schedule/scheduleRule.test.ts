import { describe, expect, it } from '@jest/globals';
import { expandIcalOccurrences } from '@/lib/scheduleOccurrences';
import {
  buildScheduleICal,
  firstScheduleDate,
  icalTimingLines,
  nextScheduleDates,
  SCHEDULE_MESSAGES,
  scheduleTimeLabel,
  validateScheduleRule,
  type ScheduleRule,
} from './scheduleRule';

const once: ScheduleRule = { kind: 'once', date: '2026-12-24', startTime: '18:00', endTime: '19:30' };

describe('buildScheduleICal', () => {
  it('writes a one-time rule as RSVP does: CRLF, floating DTSTART and DTEND, no RRULE', () => {
    expect(buildScheduleICal(once)).toBe(
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261224T180000\r\nDTEND:20261224T193000\r\nEND:VEVENT\r\nEND:VCALENDAR',
    );
  });

  it('writes a weekly rule with BYDAY and no UNTIL when there is no last date', () => {
    const rule: ScheduleRule = { kind: 'weekly', date: '2026-12-18', startTime: '19:00', endTime: '21:00', days: ['FR'] };
    expect(buildScheduleICal(rule).split('\r\n')).toEqual([
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'DTSTART:20261218T190000',
      'DTEND:20261218T210000',
      'RRULE:FREQ=WEEKLY;BYDAY=FR',
      'END:VEVENT',
      'END:VCALENDAR',
    ]);
  });

  it('puts UNTIL before BYDAY and keeps the days in Sunday-first order', () => {
    const rule: ScheduleRule = {
      kind: 'weekly',
      date: '2026-12-13',
      startTime: '09:00',
      endTime: '10:30',
      days: ['SU', 'WE'],
      lastDate: '2027-01-31',
    };
    expect(buildScheduleICal(rule)).toContain('\r\nRRULE:FREQ=WEEKLY;UNTIL=20270131T235959;BYDAY=SU,WE\r\n');
  });

  it('starts a weekly rule on the first chosen day on or after the date', () => {
    // 13 Dec 2026 is a Sunday; the first Friday is the 18th.
    const rule: ScheduleRule = { kind: 'weekly', date: '2026-12-13', startTime: '19:00', endTime: '21:00', days: ['FR'] };
    expect(firstScheduleDate(rule)).toBe('2026-12-18');
    expect(buildScheduleICal(rule)).toContain('DTSTART:20261218T190000\r\nDTEND:20261218T210000');
  });

  it('is read back by Runsheet occurrence expansion on the same dates', () => {
    const rule: ScheduleRule = {
      kind: 'weekly',
      date: '2026-12-13',
      startTime: '17:30',
      endTime: '19:00',
      days: ['SU', 'SA'],
      lastDate: '2026-12-27',
    };
    const dates = expandIcalOccurrences(buildScheduleICal(rule), '2026-12-01').map((o) => o.date);
    expect(dates).toEqual(['2026-12-13', '2026-12-19', '2026-12-20', '2026-12-26', '2026-12-27']);
    expect(expandIcalOccurrences(buildScheduleICal(rule), '2026-12-01')[0].time).toBe('5:30PM');
  });
});

describe('nextScheduleDates', () => {
  it('lists the single date for a one-time rule', () => {
    expect(nextScheduleDates(once)).toEqual(['2026-12-24']);
  });

  it('lists up to four weekly dates and stops at the last date', () => {
    const rule: ScheduleRule = { kind: 'weekly', date: '2026-12-13', startTime: '09:00', endTime: '10:00', days: ['SU'] };
    expect(nextScheduleDates(rule)).toEqual(['2026-12-13', '2026-12-20', '2026-12-27', '2027-01-03']);
    expect(nextScheduleDates({ ...rule, lastDate: '2026-12-20' })).toEqual(['2026-12-13', '2026-12-20']);
  });
});

describe('validateScheduleRule', () => {
  const ok = { name: 'Christmas Eve Candlelight', repeats: 'once' as const, startTime: '18:00', endTime: '19:30' };

  it('returns the trimmed name and rule', () => {
    expect(validateScheduleRule('2026-12-24', { ...ok, name: '  Christmas   Eve  ' })).toEqual({
      ok: true,
      name: 'Christmas Eve',
      rule: once,
    });
  });

  it.each([
    ['empty name', { ...ok, name: '   ' }, { name: SCHEDULE_MESSAGES.name }],
    ['missing start', { ...ok, startTime: '' }, { time: 'Enter a start and an end time.' }],
    ['missing end', { ...ok, endTime: null }, { time: 'Enter a start and an end time.' }],
    ['end before start', { ...ok, endTime: '17:00' }, { time: 'End time must be after start time.' }],
    ['end equal to start', { ...ok, endTime: '18:00' }, { time: 'End time must be after start time.' }],
    ['weekly with no day', { ...ok, repeats: 'weekly' as const, days: [] }, { days: 'Choose at least one day.' }],
    ['weekly with only unknown days', { ...ok, repeats: 'weekly' as const, days: ['XX'] }, { days: 'Choose at least one day.' }],
  ])('rejects %s with the SPEC message', (_label, input, errors) => {
    expect(validateScheduleRule('2026-12-24', input)).toEqual({ ok: false, errors });
  });

  it('refuses an unknown repeat value instead of treating it as one time', () => {
    expect(validateScheduleRule('2026-12-24', { ...ok, repeats: 'Weekly' as never, days: ['FR'] })).toEqual({
      ok: false,
      errors: { repeats: SCHEDULE_MESSAGES.repeats },
    });
    expect(validateScheduleRule('2026-12-24', { ...ok, repeats: undefined })).toEqual({ ok: true, name: ok.name, rule: once });
  });

  it('needs the days as a list, not a string that happens to contain a code', () => {
    expect(validateScheduleRule('2026-12-24', { ...ok, repeats: 'weekly', days: 'SUN' as never })).toEqual({
      ok: false,
      errors: { days: SCHEDULE_MESSAGES.days },
    });
  });

  it('reports every failing field at once', () => {
    const result = validateScheduleRule('2026-12-24', { repeats: 'weekly', days: [] });
    expect(result).toEqual({
      ok: false,
      errors: { name: SCHEDULE_MESSAGES.name, time: SCHEDULE_MESSAGES.timeMissing, days: SCHEDULE_MESSAGES.days },
    });
  });

  it('ignores days and last date for a one-time rule', () => {
    const result = validateScheduleRule('2026-12-24', { ...ok, days: ['XX'], lastDate: 'nope' });
    expect(result).toEqual({ ok: true, name: ok.name, rule: once });
  });

  it('rejects a last date before the first occurrence', () => {
    expect(
      validateScheduleRule('2026-12-13', { ...ok, repeats: 'weekly', days: ['FR'], lastDate: '2026-12-15' }),
    ).toEqual({ ok: false, errors: { lastDate: SCHEDULE_MESSAGES.lastDate } });
    expect(
      validateScheduleRule('2026-12-13', { ...ok, repeats: 'weekly', days: ['SU'], lastDate: '2026-12-12' }),
    ).toEqual({ ok: false, errors: { lastDate: SCHEDULE_MESSAGES.lastDate } });
  });

  it('rejects malformed times and dates', () => {
    expect(validateScheduleRule('2026-02-30', ok)).toEqual({ ok: false, errors: { date: SCHEDULE_MESSAGES.date } });
    expect(validateScheduleRule('2026-12-24', { ...ok, startTime: '25:00' })).toEqual({
      ok: false,
      errors: { time: SCHEDULE_MESSAGES.timeMissing },
    });
  });

  it('caps the name at Rock\'s 50 characters', () => {
    const result = validateScheduleRule('2026-12-24', { ...ok, name: 'x'.repeat(51) });
    expect(result.ok).toBe(false);
  });
});

describe('helpers', () => {
  it('labels start times as runsheet titles do', () => {
    expect(scheduleTimeLabel({ startTime: '18:00' })).toBe('6PM');
    expect(scheduleTimeLabel({ startTime: '09:30' })).toBe('9:30AM');
    expect(scheduleTimeLabel({ startTime: '00:00' })).toBe('12AM');
  });

  it('matches a stored midnight UNTIL to the same rule, but not to a different last date', () => {
    const rule: ScheduleRule = {
      kind: 'weekly',
      date: '2026-12-13',
      startTime: '09:00',
      endTime: '10:00',
      days: ['SU'],
      lastDate: '2027-01-31',
    };
    const legacy = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261213T090000\r\nDTEND:20261213T100000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270131T000000;BYDAY=SU\r\nEND:VEVENT\r\nEND:VCALENDAR';
    expect(icalTimingLines(legacy)).toEqual(icalTimingLines(buildScheduleICal(rule)));
    const otherEnd = legacy.replace('UNTIL=20270131T000000', 'UNTIL=20270130T000000');
    expect(icalTimingLines(otherEnd)).not.toEqual(icalTimingLines(buildScheduleICal(rule)));
  });

  it('compares only the timing lines of stored iCalendar text', () => {
    const ours = buildScheduleICal(once);
    const rockRewrite = 'BEGIN:VCALENDAR\nPRODID:-//rock\nBEGIN:VEVENT\nDTEND:20261224T193000\nDTSTAMP:20261201T000000\nDTSTART:20261224T180000\nEND:VEVENT\nEND:VCALENDAR';
    expect(icalTimingLines(rockRewrite)).toEqual(icalTimingLines(ours));
  });
});
