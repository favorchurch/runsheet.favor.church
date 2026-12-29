import { awaitingDaysAhead, REPEATING_DAYS_AHEAD } from './awaitingRule';

const WEEKLY = 'BEGIN:VEVENT\r\nDTSTART:20270103T100000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT';
const DAILY = 'BEGIN:VEVENT\r\nDTSTART:20270103T000000\r\nRRULE:FREQ=DAILY\r\nEND:VEVENT';
const DATES = 'BEGIN:VEVENT\r\nDTSTART:20270118T190000\r\nRDATE:20270119T190000,20270121T190000\r\nEND:VEVENT';
const on = (day: string) => WEEKLY.replace('BYDAY=SU', `BYDAY=${day}`);
const ahead = (name: string, type: Parameters<typeof awaitingDaysAhead>[1], iCalendarContent = WEEKLY, campus: Parameters<typeof awaitingDaysAhead>[2] = 'MNL') =>
  awaitingDaysAhead({ name, iCalendarContent }, type, campus);

describe('which events are listed before they have a runsheet', () => {
  it('lists repeating services eight weeks ahead', () => {
    expect(REPEATING_DAYS_AHEAD).toBe(56);
    expect(ahead('MNL Crowne 9AM', 'sunday')).toBe(56);
    expect(ahead('BNE Friday Youth Service', 'youth', on('FR'), 'BNE')).toBe(56);
    expect(ahead('MNL 1PM Saturday Youth', 'youth', on('SA'))).toBe(56);
    expect(ahead('MNL Grow - Bible Essentials', 'grow')).toBe(56);
  });

  it('lists an event with dates of its own always', () => {
    expect(ahead('MNL Prayer Night', 'events', DATES)).toBe(Infinity);
    expect(ahead('BNE Family Night', 'events', DATES)).toBe(Infinity);
  });

  it('lists weekly youth on the day of its campus only', () => {
    expect(ahead('MNL Youth', 'youth', on('FR'))).toBeNull();
    expect(ahead('BNE Youth', 'youth', on('SA'), 'BNE')).toBeNull();
    expect(ahead('SEL Youth', 'youth', on('WE'), 'SEL')).toBeNull();
    expect(ahead('MNL Youth', 'youth', on('SA,SU'))).toBeNull();
    // Without a day of its own the rule repeats on the day it starts: 2 January 2027 is a Saturday.
    const plain = 'BEGIN:VEVENT\r\nDTSTART;TZID=Asia/Manila:20270102T130000\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT';
    expect(ahead('MNL Youth', 'youth', plain)).toBe(56);
    expect(ahead('BNE Youth', 'youth', plain, 'BNE')).toBeNull();
    expect(ahead('SEL Youth Camp', 'youth', DATES, 'SEL')).toBe(Infinity);
  });

  it.each([
    ['Kids services', 'MNL Crowne 9AM - Kids', 'kids', WEEKLY, 'MNL'],
    ['a weekly gathering', 'BNE | Favor Uni', 'events', WEEKLY, 'BNE'],
    ['another weekly youth', 'BNE 10AM Sunday Youth', 'youth', on('FR'), 'BNE'],
    ['a youth outreach', 'BNE Youth Outreach', 'youth', on('FR'), 'BNE'],
    ['a Connect event', 'MNL Connect Leaders Night', 'events', DATES, 'MNL'],
    ['set-up times', 'MNL Ingress', 'sunday', WEEKLY, 'MNL'],
    ['a test', 'BNE Youth TEST', 'youth', on('FR'), 'BNE'],
    ['a daily schedule', 'BNE Morning', 'sunday', DAILY, 'BNE'],
  ] as const)('leaves out %s', (_, name, type, ical, campus) => {
    expect(ahead(name, type, ical, campus)).toBeNull();
  });
});
