/**
 * @jest-environment jsdom
 */
import type { PlanActivity } from '@/lib/v3/plan/types';
import { dayOf, rememberDay, sameDay, serviceOf, servicesOfDay, switchesTo } from '../day';
import { findRow, rowName } from '../place';

const option = (channelId: number, name: string, time = '') => ({ channelId, name, time });
const TEN = option(1, 'MNL Metrotent // January 3, 2027 // 10AM', '10AM');
const ALL = [
  option(3, 'MNL Metrotent // January 3, 2027 // 6:30PM'),
  option(2, 'MNL Metrotent // January 3, 2027 // 4PM', '4PM'),
  TEN,
  option(4, 'MNL Presence // January 3, 2027 // 1PM', '1PM'),
  option(5, 'BNE Metrotent // January 3, 2027 // 9AM', '9AM'),
  option(6, 'MNL Metrotent // January 10, 2027 // 10AM', '10AM'),
];

describe('the services of a day at a venue', () => {
  it('are in time order, the open one included, without another venue, campus or day', () => {
    expect(servicesOfDay(TEN, ALL)).toEqual([
      { channelId: 1, text: '10AM' },
      { channelId: 2, text: '4PM' },
      { channelId: 3, text: '6:30PM' },
    ]);
  });

  it('are none for a service alone on its day, a template and a Global runsheet', () => {
    expect(servicesOfDay(ALL[5], ALL)).toEqual([]);
    expect(servicesOfDay(option(9, 'MNL Metrotent'), ALL)).toEqual([]);
    expect(servicesOfDay(option(9, 'Global Prayer // January 3, 2027 // 6PM'), ALL)).toEqual([]);
  });

  it('are none for the weeks of a Grow class, which are different days', () => {
    const weeks = ['January 3', 'January 10'].map((date, at) => option(20 + at, `MNL Grow 1 // ${date}, 2027 // 10AM`));
    expect(servicesOfDay(weeks[0], weeks)).toEqual([]);
  });
});

describe('the remembered day', () => {
  beforeEach(() => rememberDay(1, servicesOfDay(TEN, ALL)));

  it('knows a switch from a way out', () => {
    expect(sameDay(1, 2)).toBe(true);
    expect(switchesTo(1, '/services/2?view=bulk')).toBe(true);
    expect(switchesTo(1, '/runsheet?service=3')).toBe(true);
    for (const href of ['/services/1', '/services/4', '/services', '/runsheet', '/', '/roster']) expect(switchesTo(1, href)).toBe(false);
  });

  it('ends when its service is alone, and not for another one', () => {
    rememberDay(9, []);
    expect(dayOf(1)).toHaveLength(3);
    rememberDay(1, []);
    expect(dayOf(1)).toEqual([]);
  });

  it('reads a service from an address', () => {
    expect(serviceOf('/services/12?from=home')).toBe(12);
    expect(serviceOf('/runsheet?autoService=7')).toBe(7);
    expect(serviceOf('/services/new')).toBeNull();
  });
});

describe('the same activity in another service', () => {
  const row = (id: number, titleText: string, siblingKey?: string) => ({ id, titleText, siblingKey }) as PlanActivity;
  const ten = [row(1, 'Welcome', 'k1'), row(2, 'Song'), row(3, 'Song')];

  it('is found by its shared key, else by its title and turn', () => {
    const four = [row(11, 'Song'), row(12, 'Hello', 'k1'), row(13, 'song ')];
    expect(findRow(four, rowName(ten, 1)!)).toBe(1);
    expect(findRow(four, rowName(ten, 3)!)).toBe(2);
    expect(findRow([row(21, 'Prayer')], rowName(ten, 2)!)).toBe(-1);
    expect(rowName(ten, 99)).toBeNull();
  });
});
