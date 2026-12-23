import { describe, expect, it } from '@jest/globals';
import type { ServiceGroup, ServiceRow } from '@/lib/v3/services/serviceList';
import { arrivalChannelId, arrivalReturnPath, type ArrivalQuery } from './arrival';

const TITLES: Record<number, string> = {
  1: 'MNL Crowne // December 13, 2026 // 9AM',
  2: 'MNL Crowne // December 13, 2026 // 11:30AM',
  3: 'MNL Youth // December 18, 2026 // 7PM',
  4: 'MNL Prayer Night // December 16, 2026 // 7PM',
  5: 'BNE Sunday // December 13, 2026 // 9AM',
  6: 'MNL Kids Church // December 13, 2026 // 9AM',
  7: 'MNL Good Friday // December 18, 2026 // 3PM',
  8: 'MNL Good Friday Overflow // December 18, 2026 // 3PM',
  9: 'MNL Crowne // December 20, 2026 // AM',
};
const GROUPS = [
  { key: 'today', services: [1, 2, 5, 6].map((id) => ({ id, title: TITLES[id] }) as ServiceRow) },
  { key: 'week', services: [3, 4, 7, 8, 9].map((id) => ({ id, title: TITLES[id] }) as ServiceRow) },
] as ServiceGroup[];

const match = (campus: string, date: string, time: string, type: string) => arrivalChannelId(GROUPS, { campus, date, time, type });

describe('arrival matching', () => {
  it('opens a Sunday service, and the second service of the same day by its time', () => {
    expect(match('MNL', '2026-12-13', '09:00', 'sunday')).toBe(1);
    expect(match('MNL', '2026-12-13', '11:30', 'sunday')).toBe(2);
  });

  it('opens a youth service and another non-Sunday event', () => {
    expect(match('MNL', '2026-12-18', '19:00', 'youth')).toBe(3);
    expect(match('MNL', '2026-12-16', '19:00', 'other')).toBe(4);
  });

  it('keeps another campus on the same date and time apart', () => {
    expect(match('BNE', '2026-12-13', '09:00', 'sunday')).toBe(5);
    expect(match('SEL', '2026-12-13', '09:00', 'sunday')).toBeNull();
  });

  it('keeps the Kids runsheet at the same time as the main service apart', () => {
    expect(match('MNL', '2026-12-13', '09:00', 'kids')).toBe(6);
    expect(match('MNL', '2026-12-13', '09:00', 'sunday')).toBe(1);
  });

  it('opens nothing for two equal matches', () => {
    expect(match('MNL', '2026-12-18', '15:00', 'other')).toBeNull();
  });

  it('never matches a title with a bare AM', () => {
    expect(match('MNL', '2026-12-20', '09:00', 'sunday')).toBeNull();
    expect(match('MNL', '2026-12-20', 'AM', 'sunday')).toBeNull();
  });

  it('opens nothing for a missing, invalid or repeated value', () => {
    const good: ArrivalQuery = { campus: 'MNL', date: '2026-12-13', time: '09:00', type: 'sunday' };
    expect(arrivalChannelId(GROUPS, good)).toBe(1);
    for (const key of ['campus', 'date', 'time', 'type'] as const) {
      expect([key, arrivalChannelId(GROUPS, { ...good, [key]: undefined })]).toEqual([key, null]);
      expect([key, arrivalChannelId(GROUPS, { ...good, [key]: [good[key] as string] })]).toEqual([key, null]);
      expect([key, arrivalChannelId(GROUPS, { ...good, [key]: 'x' })]).toEqual([key, null]);
    }
    expect(match('MNL', '2026-12-13', '9:00', 'sunday')).toBeNull();
  });
});

describe('arrivalReturnPath', () => {
  it('keeps the four arrival values and nothing else', () => {
    const query = { campus: 'MNL', date: '2026-12-13', time: '09:00', type: 'sunday', next: 'https://evil.example' } as ArrivalQuery;
    expect(arrivalReturnPath(query)).toBe('/services?campus=MNL&date=2026-12-13&time=09%3A00&type=sunday');
  });

  it('is plain /services with nothing to keep', () => {
    expect(arrivalReturnPath({})).toBe('/services');
    expect(arrivalReturnPath({ campus: ['MNL', 'BNE'] })).toBe('/services');
  });
});
