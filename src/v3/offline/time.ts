/** "9:46 AM" in the viewer's clock. */
export function formatClockTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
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
  const day = date
    .toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    })
    .replace(',', '');
  return `${time}, ${day}`;
}
