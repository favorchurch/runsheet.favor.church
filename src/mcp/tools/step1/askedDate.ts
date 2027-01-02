import type { ServiceRow } from '@/lib/v3/services/serviceList';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const WEEKDAY = '(?:(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?,?\\s+)?';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const YEAR = '(?:,?\\s+(\\d{4}))?';
const ISO = new RegExp(`\\b${WEEKDAY}(\\d{4})-(\\d{2})-(\\d{2})\\b`, 'i');
const MONTH_FIRST = new RegExp(`\\b${WEEKDAY}${MONTH}\\s+${DAY}${YEAR}\\b`, 'i');
const DAY_FIRST = new RegExp(`\\b${WEEKDAY}${DAY}\\s+${MONTH}${YEAR}\\b`, 'i');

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
  const words = query.replace(found[0], ' ').toLowerCase().split(/[\s,]+/).filter(Boolean);
  const onDay = (date: string | null | undefined) => Boolean(date && (year ? date === `${year}-${day}` : date.slice(5) === day));
  return (row) => {
    const text = `${row.title} ${row.time}`.toLowerCase();
    // A Global service is on its day in Manila too, as its title has it.
    return (onDay(row.date) || onDay(row.global?.manilaDate)) && words.every((word) => text.includes(word));
  };
}
