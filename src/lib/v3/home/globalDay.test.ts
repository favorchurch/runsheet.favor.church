/** Issue 543 C: Home's next service day with a Global runsheet on it. */
import { buildServiceRow } from '@/lib/v3/services/serviceList';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { campusShiftMinutes, compactRundown, nextServiceDay, readyHomeDay } from './nextServiceDay';

const NOW = new Date('2026-12-13T09:47:00+08:00');

function row(id: number, title: string, campus: RunsheetCampusCode = 'MNL') {
  return buildServiceRow({ id, title, canEdit: false, session: null, growSchedules: [], now: NOW, clockCampus: campus });
}

const PRAYER = 'Global Prayer Night // January 20, 2027 // 6PM';
const day = (rows: ReturnType<typeof row>[], campusName = 'Manila') =>
  readyHomeDay({
    campusName,
    date: rows[0].date!,
    rows,
    rundowns: rows.map(() => ({ state: 'empty' as const })),
    assignments: [],
    href: (id) => `/services/${id}`,
  });

describe('Home with a Global runsheet', () => {
  it('takes a Global day as the next service day, as any midweek service', () => {
    const rows = [row(2, 'MNL Crowne // January 24, 2027 // 10AM'), row(1, PRAYER)];
    expect(nextServiceDay(rows, '2027-01-18')).toMatchObject({ date: '2027-01-20', rows: [{ id: 1 }] });
  });

  it('counts no second campus for its empty campus', () => {
    const value = day([row(1, PRAYER), row(2, 'MNL Presence // January 20, 2027 // 7:30PM')]);
    expect(value.cards.map((card) => card.meta)).toEqual(['Global Prayer Night', 'Presence']);
    expect(value.meta).toEqual(['Manila', '2 services']);
    // Two campuses of their own still name their codes.
    const two = day([row(2, 'MNL Presence // January 20, 2027 // 7:30PM'), row(3, 'BNE Presence // January 20, 2027 // 7:30PM'), row(1, PRAYER)]);
    expect(two.cards.map((card) => card.meta)).toEqual(['MNL Presence', 'BNE Presence', 'Global Prayer Night']);
  });

  it('names no venue on the day line when only Global is on', () => {
    expect(day([row(1, PRAYER, 'BNE')], 'Brisbane').meta).toEqual(['Brisbane', '1 service']);
  });

  it('says no Sunday service for a Global runsheet on a Sunday', () => {
    expect(day([row(1, 'Global Vision // January 24, 2027 // 6PM')]).cards[0].meta).toBe('Global Vision');
  });

  it('heads the card with the campus time and gives the Manila one outside Manila', () => {
    expect(day([row(1, PRAYER)]).cards[0]).toMatchObject({ heading: '6PM', global: {} });
    expect(day([row(1, PRAYER)]).cards[0].global).toEqual({});
    expect(day([row(1, PRAYER, 'BNE')]).cards[0]).toMatchObject({ heading: '8PM', global: { manila: '6PM MNL' } });
    expect(day([row(1, PRAYER, 'SEL')]).cards[0]).toMatchObject({ heading: '7PM', global: { manila: '6PM MNL' } });
    expect(day([row(2, 'MNL Presence // January 20, 2027 // 7:30PM')]).cards[0]).not.toHaveProperty('global');
  });

  it('reads the cue times on the campus clock', () => {
    const activities = [{ id: 1, titleText: 'Welcome', plannedStartMinutes: 18 * 60 }] as PlanActivity[];
    expect(campusShiftMinutes(row(1, PRAYER))).toBe(0);
    expect(campusShiftMinutes(row(1, PRAYER, 'BNE'))).toBe(120);
    expect(campusShiftMinutes(row(1, PRAYER, 'SEL'))).toBe(60);
    expect(campusShiftMinutes(row(2, 'MNL Presence // January 20, 2027 // 7:30PM'))).toBe(0);
    expect(compactRundown(activities, true, 120)).toMatchObject({ cues: [{ time: '8:00' }] });
  });
});
