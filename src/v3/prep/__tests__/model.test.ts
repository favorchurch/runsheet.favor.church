import type { PlanActivity } from '@/lib/v3/plan/types';
import { prepRefusal } from '@/lib/v3/prep/model';
import { serviceSchedule } from '@/v3/live-edit/lifecycle';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { retime } from '@/v3/workspace/model';
import { atEvent, fromInput, leadWords, moveBetween, plannedEnd, prepDay, prepEvent, spanWords, toInput, withStart, type PrepTimes } from '../model';

const NINE = 9 * 60;
const times = (event: number | null, shift = 0, dateKey: string | null = '2027-01-01'): PrepTimes => ({ event, shift, dateKey });
const row = (id: number, minutes: number, section?: PlanActivity['section']): PlanActivity => ({
  ...fixturePlan({ canEdit: true }).activities[0],
  id,
  titleText: `Row ${id}`,
  durationMinutes: minutes,
  section,
});

it('reads the event from the name, and none for a template or a name without a time', () => {
  const read = (name: string) => prepEvent(name, serviceSchedule(name));
  expect(read('MNL Sunday Service // December 13, 2026 // 9AM')).toEqual({ event: NINE, dateKey: '2026-12-13' });
  expect(read('MNL Sunday Service // December 13, 2026').event).toBeNull();
});

it('says how long prep is', () => {
  expect(leadWords(8 * 60, times(NINE))).toBe('1 hr before 9:00 AM');
  expect(leadWords(NINE, times(NINE))).toBe('together with the service');
  expect(leadWords(NINE + 30, times(NINE))).toBe('after the service start, 9:00 AM');
  expect(leadWords(8 * 60, times(null))).toBe('');
  // Set in the classic editor: on the event's own day, whatever the gap.
  expect(leadWords(7 * 60, times(20 * 60))).toBe('13 hr before 8:00 PM');
  expect(prepDay(7 * 60, times(20 * 60))).toBeNull();
  expect([0, 45, 60, 95].map(spanWords)).toEqual(['0 min', '45 min', '1 hr', '1 hr 35 min']);
});

it('refuses a start after the event, or more than 12 hours before it, and says which', () => {
  const after = 'Prep starts before the service, X, or together with it.';
  const early = 'Prep can start at most 12 hours before the service, X.';
  const why = (start: number, event: number) => prepRefusal(start, event, 'X');
  expect(why(23 * 60 + 30, 30)).toBeNull();
  expect(why(12 * 60 + 30, 30)).toBeNull();
  expect(why(12 * 60 + 29, 30)).toBe(after);
  expect(why(NINE, NINE)).toBeNull();
  expect(why(NINE + 1, NINE)).toBe(after);
  expect(why(8 * 60, 20 * 60)).toBeNull();
  expect(why(7 * 60 + 59, 20 * 60)).toBe(early);
  expect(why(0, 20 * 60)).toBe(early);
  expect(why(20 * 60 + 1, 20 * 60)).toBe(after);
});

it('measures a move across midnight from the event', () => {
  expect(moveBetween(23 * 60 + 30, 15, 30)).toBe(45);
  expect(moveBetween(15, 22 * 60 + 45, 30)).toBe(-90);
  expect(moveBetween(8 * 60, 7 * 60, null)).toBe(-60);
  expect(moveBetween(7 * 60, 9 * 60, 20 * 60)).toBe(120);
});

it('names the date of prep only where it is another one, on the clock shown', () => {
  expect(prepDay(23 * 60 + 30, times(30))).toBe('Thu 31 Dec');
  expect(prepDay(10, times(30))).toBeNull();
  // 12:30 AM in Manila is 2:30 AM in Brisbane, and 11:30 PM is 1:30 AM of the same date there.
  expect(prepDay(23 * 60 + 30, times(30, 120))).toBeNull();
  expect(prepDay(22 * 60 - 30, times(22 * 60 + 30, 120))).toBe('Fri 1 Jan');
});

it('finds what is on at the event through set section ends', () => {
  const rows = [row(1, 0, { kind: 'end', minutes: 60 }), row(2, 10), row(3, 0, { kind: 'none' }), row(4, 20)];
  // Row 2 ends at 8:10 and the next section starts at its set 9:00.
  expect(atEvent(rows, 8 * 60, NINE)).toBe('Row 4');
  expect(atEvent(rows, 8 * 60 + 30, NINE)).toBeNull();
  expect(atEvent(rows, 6 * 60, NINE)).toBeNull();
  expect(plannedEnd(rows, 8 * 60)).toBe(NINE + 20);
});

it('reads and writes a time field on the clock shown', () => {
  expect(toInput(-30)).toBe('23:30');
  expect(toInput(24 * 60 + 5)).toBe('00:05');
  expect(fromInput('00:15', 60)).toBe(23 * 60 + 15);
  expect(fromInput('07:30', 0)).toBe(450);
  expect([fromInput('', 0), fromInput('7:30', 0), fromInput('24:00', 0)]).toEqual([null, null, null]);
});

it('moves a plan with its lengths, order and set times as they are', () => {
  const plan = fixturePlan({ canEdit: true });
  const rows = retime([row(90, 0, { kind: 'end', minutes: 30 }), ...plan.activities], 8 * 60);
  const moved = withStart({ ...plan, activities: rows }, 7 * 60 + 30);
  expect(moved.activities.map(({ id, durationMinutes, section }) => ({ id, durationMinutes, section }))).toEqual(rows.map(({ id, durationMinutes, section }) => ({ id, durationMinutes, section })));
  expect(moved.activities.map((one) => one.plannedStartMinutes)).toEqual(rows.map((one) => one.plannedStartMinutes - 30));
  expect(moved.serviceStart).toBe('7:30:00 AM');
  expect(moved.plannedEndMinutes).toBe(plannedEnd(rows, 7 * 60 + 30));
  expect(withStart(plan, plan.serviceStartMinutes)).toBe(plan);
});
