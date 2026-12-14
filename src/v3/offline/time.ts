import { formatSavedTime } from '@/v3/sync/SyncChip';

/** "9:46 AM" in the viewer's clock, or '' for a time that cannot be read. */
export function formatClockTime(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : formatSavedTime(ms);
}

/**
 * When a plan was last confirmed: "9:46 AM" today, "9:46 AM, Sat 12 Dec" on another day, so an
 * old copy never reads as current.
 */
export function formatConfirmed(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = formatClockTime(iso);
  if (date.toDateString() === now.toDateString()) return time;
  const day = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
  return `${time}, ${day}`;
}
