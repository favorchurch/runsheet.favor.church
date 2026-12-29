import { awaitingDaysAhead, REPEATING_DAYS_AHEAD } from './awaitingRule';

const WEEKLY = 'BEGIN:VEVENT\r\nDTSTART:20270103T100000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT';
const DAILY = 'BEGIN:VEVENT\r\nDTSTART:20270103T000000\r\nRRULE:FREQ=DAILY\r\nEND:VEVENT';
const DATES = 'BEGIN:VEVENT\r\nDTSTART:20270118T190000\r\nRDATE:20270119T190000,20270121T190000\r\nEND:VEVENT';
const ahead = (name: string, type: Parameters<typeof awaitingDaysAhead>[1], iCalendarContent = WEEKLY, categoryId = 1) =>
  awaitingDaysAhead({ name, categoryId, iCalendarContent }, type);

describe('which events are listed before they have a runsheet', () => {
  it('lists repeating services eight weeks ahead', () => {
    expect(REPEATING_DAYS_AHEAD).toBe(56);
    expect(ahead('MNL Crowne 9AM', 'sunday')).toBe(56);
    expect(ahead('BNE Friday Youth Service', 'youth')).toBe(56);
    expect(ahead('MNL 1PM Saturday Youth', 'youth')).toBe(56);
    expect(ahead('MNL Grow - Bible Essentials', 'grow')).toBe(56);
  });

  it('lists an event with dates of its own always', () => {
    expect(ahead('MNL Prayer Night', 'events', DATES)).toBe(Infinity);
    expect(ahead('BNE Family Night', 'events', DATES)).toBe(Infinity);
  });

  it.each([
    ['Kids services', 'MNL Crowne 9AM - Kids', 'kids', WEEKLY, 1],
    ['a weekly gathering', 'BNE | Favor Uni', 'events', WEEKLY, 306],
    ['another weekly youth', 'BNE 10AM Sunday Youth', 'youth', WEEKLY, 478],
    ['a youth outreach', 'BNE Tuesday Youth Outreach', 'youth', WEEKLY, 478],
    ['a Connect event', 'MNL Connect Leaders Night', 'events', DATES, 314],
    ['set-up times', 'MNL Ingress', 'sunday', WEEKLY, 302],
    ['staff events', 'MNL All Staff Day', 'events', DATES, 484],
    ['team nights', 'MNL Tech Team Night', 'events', DATES, 485],
    ['CIW', 'CIW', 'sunday', WEEKLY, 486],
    ['conferences', 'MNL Echo Conference: Day 1', 'events', DATES, 533],
    ['a test', 'BNE Youth TEST', 'youth', WEEKLY, 478],
    ['a daily schedule', 'BNE Morning', 'sunday', DAILY, 303],
  ] as const)('leaves out %s', (_, name, type, ical, category) => {
    expect(ahead(name, type, ical, category)).toBeNull();
  });
});
