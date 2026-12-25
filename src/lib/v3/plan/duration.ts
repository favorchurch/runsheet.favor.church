/** A single activity cannot run longer than a day. */
export const MAX_DURATION_MINUTES = 24 * 60;

/** Clamps a stored duration to a usable number of minutes (negative or junk counts as 0). */
export function normalizeDuration(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Activity durations: minutes with optional seconds (issue 355). Rock's DURATION attribute holds a
 * number of minutes, so 3 min 17 s is stored as 197/60 (the classic editor already writes it so).
 * Every comparison and display goes through whole seconds, so float noise never shows.
 */

/** Whole seconds in a stored duration (negative or junk counts as 0). */
export function durationSeconds(minutes: number): number {
  return Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes * 60) : 0;
}

/** Minutes from whole seconds. Whole minutes stay whole numbers. */
export function secondsToMinutes(seconds: number): number {
  return seconds / 60;
}

/** Two durations are the same to the second. */
export function sameDuration(a: number, b: number): boolean {
  return durationSeconds(a) === durationSeconds(b);
}

/** "3" or "3:17": what a duration box shows and accepts. */
export function durationInputText(minutes: number): string {
  const total = durationSeconds(minutes);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return secs === 0 ? String(mins) : `${mins}:${String(secs).padStart(2, '0')}`;
}

/** "3 min" when the seconds are 0, else "3:17". */
export function formatDuration(minutes: number): string {
  const text = durationInputText(minutes);
  return text.includes(':') ? text : `${text} min`;
}

/**
 * A typed duration in minutes: "3" (3 min) or "3:17" (3 min 17 s, seconds as two digits 00-59),
 * from 0 to a day. Null for anything else.
 */
export function parseDurationText(text: string): number | null {
  const match = text.trim().match(/^(\d{1,4})(?::(\d{2}))?$/);
  if (!match) return null;
  const secs = match[2] === undefined ? 0 : Number(match[2]);
  if (secs > 59) return null;
  const total = Number(match[1]) * 60 + secs;
  if (total > MAX_DURATION_MINUTES * 60) return null;
  return secondsToMinutes(total);
}

/**
 * A duration as stored in Rock: whole minutes as "3" (as before), seconds as minutes with six
 * decimals ("3.283333" for 3:17, which reads back to the same second). The fixed form also tells a
 * stored value from typed text: "4.5" typed in a box is not a duration, "4.500000" stored is 4:30.
 */
export function durationToStored(minutes: number): string {
  const seconds = durationSeconds(minutes);
  return seconds % 60 === 0 ? String(seconds / 60) : (seconds / 60).toFixed(6);
}

/** Whether a value is a duration in the stored form durationToStored writes, from 0 to a day. */
export function isStoredDuration(value: string): boolean {
  if (!/^\d{1,4}(\.\d{6})?$/.test(value)) return false;
  const minutes = Number(value);
  return minutes <= MAX_DURATION_MINUTES && durationToStored(minutes) === value;
}

/**
 * How far later activities move: "41 min 43 s", "41 min" when the seconds are 0, "30 s" under a
 * minute. Rico asked for words here, never "41:43" (2026-12-20).
 */
export function formatShift(minutes: number): string {
  const total = durationSeconds(Math.abs(minutes));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (secs === 0) return `${mins} min`;
  return mins === 0 ? `${secs} s` : `${mins} min ${secs} s`;
}

/** Minutes rounded to the nearest whole minute (30 s or more rounds up), through whole seconds. */
export function roundToMinute(minutes: number): number {
  return Math.round(Math.round(minutes * 60) / 60);
}
