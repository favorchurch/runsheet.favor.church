import { describe, expect, it } from '@jest/globals';
import {
  checkUpcomingCount,
  isBatchMode,
  planBatchOptions,
  sessionBaseName,
  upcomingCountMessage,
  type Occurrence,
  type ScheduleOnDate,
} from './batchPlan';
import { BATCH_ERRORS, checkBatchMode, selectRows } from './batchInput';

const crowne: ScheduleOnDate[] = [
  { id: 55, name: 'MNL Crowne 9AM', time: '9AM' },
  { id: 56, name: 'MNL Crowne 11AM', time: '11AM' },
  { id: 57, name: 'MNL Crowne 4PM', time: '4PM' },
  { id: 58, name: 'MNL Prayer Night 7PM', time: '7PM' },
];
const sundays = (dates: string[], time = '9AM'): Occurrence[] => dates.map((date) => ({ date, time }));
const base = { campus: 'MNL' as const, type: 'sunday' as const, date: '2026-12-20', scheduleId: 55, onDate: crowne };

describe('sessionBaseName', () => {
  it('drops times and case so sessions of one service match', () => {
    expect(sessionBaseName('MNL Crowne 9AM')).toBe('mnl crowne');
    expect(sessionBaseName('MNL  Crowne 11:30 pm')).toBe('mnl crowne');
    expect(sessionBaseName('MNL Prayer Night 7PM')).not.toBe(sessionBaseName('MNL Crowne 7PM'));
  });
});

describe('planBatchOptions: All sessions on this date', () => {
  it('lists every session of the same service on the date, in the order Rock gives, and nothing else', () => {
    const { sessions } = planBatchOptions({ ...base, occurrences: [] });
    expect(sessions?.map((r) => [r.key, r.title])).toEqual([
      ['55:2026-12-20', 'MNL Crowne // December 20, 2026 // 9AM'],
      ['56:2026-12-20', 'MNL Crowne // December 20, 2026 // 11AM'],
      ['57:2026-12-20', 'MNL Crowne // December 20, 2026 // 4PM'],
    ]);
  });

  it('is not offered when the service has one session on the date', () => {
    expect(planBatchOptions({ ...base, scheduleId: 58, occurrences: [] }).sessions).toBeNull();
  });

  it('counts two schedules at the same time as one session', () => {
    const onDate = [
      { id: 55, name: 'MNL Crowne 9AM', time: '9AM' },
      { id: 59, name: 'MNL Crowne', time: '9AM' },
    ];
    expect(planBatchOptions({ ...base, onDate, occurrences: [] }).sessions).toBeNull();
  });

  it('keeps the chosen schedule when another schedule has the same session title', () => {
    const onDate = [
      { id: 59, name: 'MNL Crowne', time: '9AM' },
      { id: 55, name: 'MNL Crowne 9AM', time: '9AM' },
      { id: 56, name: 'MNL Crowne 11AM', time: '11AM' },
    ];
    const { sessions } = planBatchOptions({ ...base, onDate, occurrences: [] });
    expect(sessions?.map((r) => r.key)).toEqual(['55:2026-12-20', '56:2026-12-20']);
  });

  it('offers nothing when the chosen schedule is not on the date', () => {
    expect(planBatchOptions({ ...base, scheduleId: 99, occurrences: sundays(['2026-12-20', '2026-12-27']) })).toEqual({
      sessions: null,
      upcoming: null,
      course: null,
    });
  });

  it('offers nothing when the chosen schedule names another campus', () => {
    const onDate = [
      { id: 60, name: 'BNE Crowne 9AM', time: '9AM' },
      { id: 61, name: 'BNE Crowne 11AM', time: '11AM' },
    ];
    expect(planBatchOptions({ ...base, onDate, scheduleId: 60, occurrences: sundays(['2026-12-20', '2026-12-27']) })).toEqual({
      sessions: null,
      upcoming: null,
      course: null,
    });
  });
});

describe('planBatchOptions: Upcoming dates and course sessions', () => {
  it('counts the chosen date as the first date and defaults to 4', () => {
    const occurrences = sundays(['2026-12-20', '2026-12-27', '2027-01-03', '2027-01-10', '2027-01-17']);
    const { upcoming, course } = planBatchOptions({ ...base, occurrences });
    expect(upcoming).toMatchObject({ max: 5, defaultCount: 4 });
    expect(upcoming?.rows[0]).toEqual({
      key: '55:2026-12-20',
      scheduleId: 55,
      date: '2026-12-20',
      time: '9AM',
      title: 'MNL Crowne // December 20, 2026 // 9AM',
    });
    expect(upcoming?.rows.map((r) => r.date)).toEqual(occurrences.map((o) => o.date));
    expect(course).toBeNull();
  });

  it('offers every date Rock lists for an open-ended weekly schedule', () => {
    const dates = Array.from({ length: 53 }, (_, i) => new Date(Date.UTC(2026, 11, 20 + 7 * i)).toISOString().slice(0, 10));
    const { upcoming } = planBatchOptions({ ...base, occurrences: sundays(dates) });
    expect(upcoming).toMatchObject({ max: 53, defaultCount: 4 });
    expect(upcoming?.rows).toHaveLength(53);
    expect(upcoming?.rows.at(-1)?.date).toBe('2027-12-19');
  });

  it('keeps every remaining session of a long Grow course', () => {
    const dates = Array.from({ length: 15 }, (_, i) => new Date(Date.UTC(2026, 11, 19 + 7 * i)).toISOString().slice(0, 10));
    const onDate = [{ id: 70, name: 'Grow 101', time: '5PM' }];
    const plan = planBatchOptions({ campus: 'MNL', type: 'grow', date: '2026-12-19', scheduleId: 70, onDate, occurrences: sundays(dates, '5PM') });
    expect(plan.course).toHaveLength(15);
  });

  it('defaults to the maximum when Rock has fewer than 4', () => {
    expect(planBatchOptions({ ...base, occurrences: sundays(['2026-12-20', '2026-12-27']) }).upcoming).toMatchObject({
      max: 2,
      defaultCount: 2,
    });
  });

  it('is not offered with only the chosen date left', () => {
    expect(planBatchOptions({ ...base, occurrences: sundays(['2026-12-20']) }).upcoming).toBeNull();
  });

  it('is not offered when Rock\'s dates do not start on the chosen date', () => {
    expect(planBatchOptions({ ...base, occurrences: sundays(['2026-12-27', '2027-01-03']) }).upcoming).toBeNull();
  });

  it('gives a Grow course All remaining sessions instead of Upcoming dates', () => {
    const onDate = [{ id: 70, name: 'Grow 101', time: '5PM' }];
    const occurrences = sundays(['2026-12-19', '2026-12-26', '2027-01-02'], '5PM');
    const plan = planBatchOptions({ campus: 'MNL', type: 'grow', date: '2026-12-19', scheduleId: 70, onDate, occurrences });
    expect(plan.upcoming).toBeNull();
    expect(plan.course?.map((r) => r.title)).toEqual([
      'MNL Grow 101 // December 19, 2026 // 5PM',
      'MNL Grow 101 // December 26, 2026 // 5PM',
      'MNL Grow 101 // January 2, 2027 // 5PM',
    ]);
  });

  it('offers no course batch for a one-session Grow course', () => {
    const onDate = [{ id: 70, name: 'Grow 101', time: '5PM' }];
    const plan = planBatchOptions({ campus: 'MNL', type: 'grow', date: '2026-12-19', scheduleId: 70, onDate, occurrences: sundays(['2026-12-19'], '5PM') });
    expect(plan.course).toBeNull();
  });
});

describe('checkUpcomingCount', () => {
  it.each([2, 5, 8])('accepts %p of 8', (count) => {
    expect(checkUpcomingCount(count, 8)).toEqual({ ok: true, count });
  });

  it.each([1, 0, -3, 9, 2.5, Number.NaN, '4', null, undefined])('refuses %p of 8 with the SPEC message', (count) => {
    expect(checkUpcomingCount(count, 8)).toEqual({ ok: false, error: 'Enter a number from 2 to 8.' });
  });

  it('never names a range below 2', () => {
    expect(upcomingCountMessage(5)).toBe('Enter a number from 2 to 5.');
    expect(checkUpcomingCount(1, 1)).toEqual({ ok: false, error: 'Enter a number from 2 to 2.' });
  });
});

describe('batch request checks', () => {
  it('knows the three modes', () => {
    expect(['sessions', 'upcoming', 'course'].every(isBatchMode)).toBe(true);
    expect(isBatchMode('single')).toBe(false);
  });

  it('refuses a new schedule and an unknown mode', () => {
    expect(checkBatchMode({ mode: 'upcoming', newSchedule: { name: 'x' } })).toEqual({ ok: false, error: BATCH_ERRORS.newSchedule });
    expect(checkBatchMode({ mode: 'all' })).toEqual({ ok: false, error: BATCH_ERRORS.createFor });
    expect(checkBatchMode({ mode: 'course' })).toEqual({ ok: true, mode: 'course' });
  });

  it('selects rows to retry in list order and refuses unknown or empty selections', () => {
    const rows = planBatchOptions({ ...base, occurrences: [] }).sessions!;
    expect(selectRows(rows, undefined)).toBe(rows);
    expect(selectRows(rows, ['57:2026-12-20', '55:2026-12-20'])?.map((r) => r.key)).toEqual(['55:2026-12-20', '57:2026-12-20']);
    expect(selectRows(rows, ['55:2026-12-27'])).toBeNull();
    expect(selectRows(rows, [])).toBeNull();
    expect(selectRows(rows, '55:2026-12-20')).toBeNull();
    expect(selectRows(rows, [55])).toBeNull();
  });
});
