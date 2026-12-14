import { extractChannelDate } from '@/lib/runsheetDate';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12-20" as the long date runsheet names use, e.g. "December 20, 2026". Null when it is not a real date. */
export function longDate(iso: string): string | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${MONTH_NAMES[month - 1]} ${day}, ${year}`;
}

/** "13:30" from a time input as the compact label names use: "1:30PM", "9AM". Null when it is not a time. */
export function timeLabel(time: string): string | null {
  const match = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  if (hours > 23 || minutes > 59) return null;
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}${minutes === 0 ? '' : `:${String(minutes).padStart(2, '0')}`}${hours < 12 ? 'AM' : 'PM'}`;
}

/**
 * The new service's name: the source name's first segment (which carries the campus marker) with the
 * new date and start time, in the "Title // December 20, 2026 // 9AM" form the rest of the app reads.
 */
export function duplicateName(sourceName: string, isoDate: string, time: string): string | null {
  const date = longDate(isoDate);
  const label = timeLabel(time);
  if (!date || !label) return null;
  const prefix = sourceName.split('//')[0]?.trim();
  return prefix ? `${prefix} // ${date} // ${label}` : null;
}

/** The date of a runsheet name as "YYYY-MM-DD" for a date input, or '' when it has none. */
export function isoDateOf(name: string): string {
  const date = extractChannelDate(name);
  if (!date) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** "09:00" for a time input from a name's trailing time ("9AM", "11:30AM"), or '' when it has none. */
export function timeInputOf(label: string): string {
  const match = label.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (!match) return '';
  let hours = Number(match[1]) % 12;
  if (match[3].toUpperCase() === 'PM') hours += 12;
  return `${String(hours).padStart(2, '0')}:${match[2] ?? '00'}`;
}
