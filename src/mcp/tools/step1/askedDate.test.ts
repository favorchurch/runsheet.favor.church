import { describe, expect, it } from '@jest/globals';
import type { ServiceRow } from '@/lib/v3/services/serviceList';
import { askedDate } from './askedDate';

const row = (title: string, date: string | null, global?: ServiceRow['global']) =>
  ({ title, name: title.split(' // ')[0], date, time: title.split(' // ')[2] ?? '', global }) as ServiceRow;
const CROWNE = row('MNL Crowne // January 10, 2027 // 3PM', '2027-01-10');
const finds = (query: string, one = CROWNE) => askedDate(query)?.(one);

describe('a day in the words of a query', () => {
  it.each([
    '2027-01-10', 'January 10', 'jan 10, 2027', 'Jan. 10th', '10 January 2027', '10th of January', 'on January 10', 'January 10 at 3:00 PM',
    'January 10 Sunday', 'Sunday, January 10, 2027.', '(Jan 10)', 'Jan 10?', 'Crowne 2027-01-10 3pm', 'mnl jan 10',
  ])('"%s" finds the service of that day', (query) => expect(finds(query)).toBe(true));

  it.each(['2026-01-10', 'January 1', 'January 11', 'Jan 10 2028', 'Kids January 10', 'January 10 9AM'])('"%s" does not', (query) => expect(finds(query)).toBe(false));

  it.each([undefined, '', 'Crowne', 'May', 'March', 'Monday', 'January 2027', '3PM'])('"%s" names no day', (query) => expect(askedDate(query)).toBeNull());

  it('finds a name that holds the same words, and a Global service by its day in Manila', () => {
    expect(finds('10-12 May', row('MNL Camp 10-12 May // May 10, 2027 // 9AM', '2027-05-10'))).toBe(true);
    expect(finds('Jan 10', row('MNL Retreat Jan 10', null))).toBe(true);
    const night = row('Global Night // January 11, 2027 // 1AM', '2027-01-10', { campus: 'MNL', manilaDate: '2027-01-11', manilaTime: '1AM' });
    expect([finds('January 10', night), finds('January 11', night), finds('January 12', night)]).toEqual([true, true, false]);
  });
});
