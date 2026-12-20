import { fieldValuesEqual, MAX_DURATION_MINUTES } from './fields';
import {
  durationInputText,
  durationSeconds,
  durationToStored,
  formatDuration,
  formatShift,
  isStoredDuration,
  parseDurationText,
  roundToMinute,
  sameDuration,
} from './duration';
import { computePlannedTimes } from './timeline';

describe('activity durations with optional seconds (issue 355)', () => {
  it('reads "3" as minutes and "3:17" as minutes and seconds', () => {
    expect(parseDurationText('3')).toBe(3);
    expect(parseDurationText(' 3:17 ')).toBeCloseTo(3 + 17 / 60, 10);
    expect(parseDurationText('0:59')).toBeCloseTo(59 / 60, 10);
    expect(parseDurationText('0:00')).toBe(0);
    expect(parseDurationText(String(MAX_DURATION_MINUTES))).toBe(MAX_DURATION_MINUTES);
  });

  it('refuses seconds past 59, single-digit seconds, and anything past a day', () => {
    for (const bad of ['3:60', '3:99', '3:5', '3:175', '1:2:3', '3.5', '-1', 'abc', '', '1441', '1440:30']) {
      expect(parseDurationText(bad)).toBeNull();
    }
  });

  it('shows "3:17" with seconds and "3 min" without', () => {
    expect(formatDuration(3)).toBe('3 min');
    expect(formatDuration(197 / 60)).toBe('3:17');
    expect(formatDuration(45 + 5 / 60)).toBe('45:05');
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(-2)).toBe('0 min');
    expect(formatDuration(Number.NaN)).toBe('0 min');
  });

  it('puts "3" or "3:17" in the box and round-trips through what is stored', () => {
    expect(durationInputText(3)).toBe('3');
    expect(durationInputText(197 / 60)).toBe('3:17');
    for (const text of ['3', '3:17', '0:01', '59:59', '1439:59']) {
      const stored = durationToStored(parseDurationText(text)!);
      expect(durationInputText(Number(stored))).toBe(text);
    }
    // Whole minutes are stored exactly as before.
    expect(durationToStored(3)).toBe('3');
    expect(durationToStored(45)).toBe('45');
    expect(durationToStored(197 / 60)).toBe('3.283333');
  });

  it('knows its own stored form from typed text', () => {
    expect(isStoredDuration('3')).toBe(true);
    expect(isStoredDuration('3.283333')).toBe(true);
    expect(isStoredDuration('4.500000')).toBe(true);
    for (const bad of ['4.5', '3.17', '3.170000', '3:17', '', '1441', '-1', '3.283333333333333']) expect(isStoredDuration(bad)).toBe(false);
  });

  it('reads what the classic editor stores (3 + 17/60) to the same second', () => {
    expect(durationSeconds(3 + 17 / 60)).toBe(197);
    expect(sameDuration(3 + 17 / 60, 197 / 60)).toBe(true);
    expect(sameDuration(3, 3 + 1 / 60)).toBe(false);
    expect(durationInputText(Number('3.283333'))).toBe('3:17');
  });

  it('treats the classic and V3 stored forms of 3:17 as the same value', () => {
    expect(fieldValuesEqual('duration', '3.283333333333333', '3.283333')).toBe(true);
    expect(fieldValuesEqual('duration', '3', '3.0')).toBe(true);
    expect(fieldValuesEqual('duration', '3.283333', '3.3')).toBe(false);
    expect(fieldValuesEqual('duration', 'abc', '0')).toBe(false);
  });

  it('rounds clock times to the nearest minute, 30 s or more up', () => {
    expect(roundToMinute(10 + 29 / 60)).toBe(10);
    expect(roundToMinute(10 + 30 / 60)).toBe(11);
    expect(roundToMinute(10 + 59 / 60)).toBe(11);
  });

  it('walks later start times from exact seconds, so rounding never drifts', () => {
    // 5:07 PM + 3:17 + 3:17 + 3:17 = 5:16:51 PM exactly; rounding each step would give 5:16 PM.
    const start = 17 * 60 + 7;
    const rows = [1, 2, 3, 4].map((id) => ({ id, durationMinutes: 197 / 60 }));
    const times = computePlannedTimes(rows, start);
    expect(roundToMinute(times[1].plannedStartMinutes)).toBe(start + 3); // 5:10:17 PM shows 5:10 PM
    expect(roundToMinute(times[2].plannedStartMinutes)).toBe(start + 7); // 5:13:34 PM shows 5:14 PM
    expect(durationSeconds(times[3].plannedStartMinutes - start)).toBe(3 * 197);
    expect(roundToMinute(times[3].plannedStartMinutes)).toBe(start + 10); // 5:16:51 PM shows 5:17 PM
  });
});

describe('formatShift', () => {
  it('says how far activities move in words, never as m:ss', () => {
    expect(formatShift(2)).toBe('2 min');
    expect(formatShift(-5)).toBe('5 min');
    expect(formatShift(2503 / 60)).toBe('41 min 43 s');
    expect(formatShift(-2503 / 60)).toBe('41 min 43 s');
    expect(formatShift(0.5)).toBe('30 s');
  });
});
