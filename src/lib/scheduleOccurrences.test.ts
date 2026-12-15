import { describe, expect, it } from '@jest/globals';
import { expandIcalOccurrences, formatIcalTime, icalStartTime, scheduleStartTime } from './scheduleOccurrences';

const wrap = (body: string) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\n${body}\r\nEND:VEVENT\r\nEND:VCALENDAR`;

describe('formatIcalTime', () => {
  it('formats whole and half hours', () => {
    expect(formatIcalTime('190000')).toBe('7PM');
    expect(formatIcalTime('083000')).toBe('8:30AM');
    expect(formatIcalTime('120000')).toBe('12PM');
    expect(formatIcalTime('000000')).toBe('12AM');
  });
});

describe('expandIcalOccurrences', () => {
  it('returns a single-date schedule', () => {
    const ical = wrap('DTSTART:20260808T090000\r\nRDATE:20260808T090000');
    expect(expandIcalOccurrences(ical, '2026-08-01')).toEqual([{ date: '2026-08-08', time: '9AM' }]);
  });

  it('includes DTSTART plus every RDATE, skipping past dates', () => {
    const ical = wrap('DTSTART:20260929T190000\r\nRDATE:20261006T190000,20261013T190000,20261020T190000');
    expect(expandIcalOccurrences(ical, '2026-10-01').map((o) => o.date)).toEqual([
      '2026-10-06',
      '2026-10-13',
      '2026-10-20',
    ]);
  });

  it('expands a weekly RRULE until UNTIL', () => {
    const ical = wrap('DTSTART:20260927T150000\r\nRRULE:FREQ=WEEKLY;UNTIL=20261018T000000;BYDAY=SU');
    expect(expandIcalOccurrences(ical, '2026-09-26')).toEqual([
      { date: '2026-09-27', time: '3PM' },
      { date: '2026-10-04', time: '3PM' },
      { date: '2026-10-11', time: '3PM' },
      { date: '2026-10-18', time: '3PM' },
    ]);
  });

  it.each(['20261227T235959', '20261227T000000'])('keeps the last date for UNTIL=%s', (until) => {
    const ical = wrap(`DTSTART:20261213T173000\r\nRRULE:FREQ=WEEKLY;UNTIL=${until};BYDAY=SU`);
    expect(expandIcalOccurrences(ical, '2026-12-01')).toEqual([
      { date: '2026-12-13', time: '5:30PM' },
      { date: '2026-12-20', time: '5:30PM' },
      { date: '2026-12-27', time: '5:30PM' },
    ]);
  });

  it('honours COUNT, INTERVAL and multi-day BYDAY', () => {
    const ical = wrap('DTSTART:20261005T190000\r\nRRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=MO,WE');
    expect(expandIcalOccurrences(ical, '2026-01-01').map((o) => o.date)).toEqual([
      '2026-10-05',
      '2026-10-07',
      '2026-10-19',
      '2026-10-21',
    ]);
  });

  it('caps at the effective end date and the limit', () => {
    const ical = wrap('DTSTART:20260927T150000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU');
    expect(expandIcalOccurrences(ical, '2026-09-26', '2026-10-05T00:00:00').map((o) => o.date)).toEqual([
      '2026-09-27',
      '2026-10-04',
    ]);
    expect(expandIcalOccurrences(ical, '2026-09-26', null, 3)).toHaveLength(3);
  });

  it('returns [] for content with no DTSTART', () => {
    expect(expandIcalOccurrences('', '2026-01-01')).toEqual([]);
  });
});

describe('icalStartTime', () => {
  it('reads DTSTART as HH:MM:SS', () => {
    expect(icalStartTime('BEGIN:VEVENT\r\nDTSTART:20260816T113000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT')).toBe('11:30:00');
  });

  it('returns null for a date-only or missing DTSTART', () => {
    expect(icalStartTime('DTSTART:20260816')).toBeNull();
    expect(icalStartTime('')).toBeNull();
  });
});

describe('scheduleStartTime', () => {
  const ical9am = 'BEGIN:VEVENT\r\nDTSTART:20260816T090000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT';

  it('prefers DTSTART from iCalendar over WeeklyTimeOfDay', () => {
    expect(scheduleStartTime(ical9am, '11:30:00')).toBe('09:00:00');
  });

  it('resolves WeeklyTimeOfDay "09:00:00" when iCal is absent', () => {
    expect(scheduleStartTime(null, '09:00:00')).toBe('09:00:00');
    expect(scheduleStartTime('', '09:00:00')).toBe('09:00:00');
  });

  it('resolves WeeklyTimeOfDay "09:00" to "09:00:00"', () => {
    expect(scheduleStartTime('', '09:00')).toBe('09:00:00');
  });

  it('returns null when iCal is absent and WeeklyTimeOfDay is null or malformed', () => {
    expect(scheduleStartTime(null, null)).toBeNull();
    expect(scheduleStartTime('', '')).toBeNull();
    expect(scheduleStartTime(null, 'not-a-time')).toBeNull();
    expect(scheduleStartTime('', '25:00:00')).toBeNull();
    expect(scheduleStartTime('DTSTART:20260816', 'malformed')).toBeNull();
  });
});

