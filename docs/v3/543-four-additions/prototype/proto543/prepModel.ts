/** Issue 543 D: the prep start is the clock the runsheet begins on; the event keeps its own start. Pure. */
import type { PlanActivity } from '@/lib/v3/plan/types';
import { walkRows } from '@/lib/v3/plan/sections';

const DAY = 1440;
/** Prep belongs to the event only within the 12 hours before it. */
export const LONGEST_LEAD = 12 * 60;

const wrap = (minutes: number) => ((Math.round(minutes) % DAY) + DAY) % DAY;

/** Minutes from prep to the event: the last such clock time at or before the event, so 11:30 PM before 12:30 AM is 60. */
export const leadOf = (event: number, prep: number) => wrap(event - prep);
export const isAfterEvent = (event: number, prep: number) => leadOf(event, prep) > LONGEST_LEAD;
/** Prep falls on the evening before the event's own date. */
export const isNightBefore = (event: number, prep: number) => !isAfterEvent(event, prep) && wrap(event) - leadOf(event, prep) < 0;

export function spanWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h ? h + ' hr' : '', m ? m + ' min' : ''].filter(Boolean).join(' ') || '0 min';
}

/** "1 hr before 9:00 AM", or "with the service at 9:00 AM". */
export function leadWords(event: number, prep: number, clock: (minutes: number) => string): string {
  const lead = leadOf(event, prep);
  if (lead > LONGEST_LEAD) return 'after the service start, ' + clock(event);
  return lead === 0 ? 'together with the service' : spanWords(lead) + ' before ' + clock(event);
}

/** What the runsheet is at when the event starts, with prep at `prep`. */
export function atEvent(rows: readonly PlanActivity[], event: number, prep: number): string | null {
  const walk = walkRows(rows, 0);
  const lead = leadOf(event, prep);
  if (lead >= walk.plannedEndMinutes) return null;
  let at = 0;
  let found: string | null = null;
  for (const row of rows) {
    if (row.section) continue;
    if (at <= lead) found = row.titleText;
    at += row.durationMinutes;
  }
  return found;
}

export const toInput = (minutes: number) => String(Math.floor(wrap(minutes) / 60)).padStart(2, '0') + ':' + String(wrap(minutes) % 60).padStart(2, '0');
export const fromInput = (value: string) => (/^\d{2}:\d{2}$/.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : null);
