import type { ServiceRow } from '@/lib/v3/services/serviceList';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
/** Words around a day that say no more than the day does. */
const BESIDE_A_DAY = /^(?:(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?|on|in|at|of|the|for)$/;
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const YEAR = '(?:,?\\s+(\\d{4}))?';
const ISO = new RegExp(`\\b(\\d{4})-(\\d{2})-(\\d{2})\\b`, 'i');
const MONTH_FIRST = new RegExp(`\\b${MONTH}\\s+${DAY}${YEAR}\\b`, 'i');
const DAY_FIRST = new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH}${YEAR}\\b`, 'i');

const monthDay = (month: string, day: string) => `${String(MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;

/**
 * The test for a query that names a day, such as "2027-01-10", "Jan 10 2027" or "Crowne 10 January", or null for one that
 * names none. A title spells its date in one way only, so the day is compared as a date and only the other words as text.
 */
export function askedDate(query: string | undefined): ((row: ServiceRow) => boolean) | null {
  if (!query) return null;
  const iso = ISO.exec(query);
  const monthFirst = iso ? null : MONTH_FIRST.exec(query);
  const dayFirst = iso || monthFirst ? null : DAY_FIRST.exec(query);
  const found = iso ?? monthFirst ?? dayFirst;
  if (!found) return null;
  const year = iso ? iso[1] : found[3];
  const day = iso ? `${iso[2]}-${iso[3]}` : monthFirst ? monthDay(monthFirst[1], monthFirst[2]) : monthDay(dayFirst![2], dayFirst![1]);
  const whole = query.toLowerCase();
  const words = query
    .replace(found[0], ' ')
    .toLowerCase()
    // A title has "3PM" for "3:00 pm".
    .replace(/(\d)(?::00)?\s*([ap]m)\b/g, '$1$2')
    .split(/[\s,.?!()]+/)
    .filter((word) => word && !BESIDE_A_DAY.test(word));
  const onDay = (date: string | null | undefined) => Boolean(date && (year ? date === `${year}-${day}` : date.slice(5) === day));
  return (row) => {
    const text = `${row.title} ${row.time}`.toLowerCase();
    // A name may hold a day of its own, such as "Camp 10-12 May".
    if (row.name.toLowerCase().includes(whole)) return true;
    // A Global service is on its day in Manila too, as its title has it.
    return (onDay(row.date) || onDay(row.global?.manilaDate)) && words.every((word) => text.includes(word));
  };
}
