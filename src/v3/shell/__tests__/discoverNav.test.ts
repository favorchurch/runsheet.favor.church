import { discoverNav } from '../liveNavigation';
import type { TodayService } from '@/v3/runsheet-tab/schedule';

const svc = (id: number, start: number, end: number): TodayService =>
  ({ id, name: 'MNL', title: 'S', dateKey: '2026-12-20', time: '', startMinutes: start, timeZone: 'Asia/Manila', window: { start, end } }) as unknown as TodayService;
// 2026-12-20 11:59 Manila = 03:59Z
const at = new Date('2026-12-20T03:59:00Z');

describe('discoverNav', () => {
  it('is null when nothing runs', () => {
    expect(discoverNav([svc(1, 600, 660)], at)).toBeNull();
    expect(discoverNav([], at)).toBeNull();
  });
  it('counts the service date when two running windows start on different days', () => {
    const yesterday = { ...svc(1, 1320, 1600), dateKey: '2026-12-19' };
    const today = svc(2, -30, 800);
    expect(discoverNav([yesterday, today], new Date('2026-12-19T16:15:00Z'))).toEqual({ href: '/services/2', live: true, liveIds: [1, 2] });
  });
  describe('a campus service and a Global one', () => {
    const zoned = (id: number, timeZone: string, start: number, dateKey = '2026-12-20') => ({ ...svc(id, start, start + 180), timeZone, dateKey });
    const global = (start: number) => zoned(2, 'Asia/Manila', start);
    const HOUR = 60;

    it.each([
      // 7:30PM Brisbane, 5:30PM Manila: campus from 6PM, Global from 5PM Manila, which is 7PM there.
      ['Brisbane', 'Australia/Brisbane', 18 * HOUR, 17 * HOUR, '2026-12-20T09:30:00Z', 2],
      // The campus one from 7:30PM started last.
      ['Brisbane', 'Australia/Brisbane', 19.5 * HOUR, 17 * HOUR, '2026-12-20T09:45:00Z', 1],
      // 6:45PM Seoul, 5:45PM Manila: campus from 6PM, Global from 5:30PM Manila, which is 6:30PM there.
      ['Seoul', 'Asia/Seoul', 18 * HOUR, 17.5 * HOUR, '2026-12-20T09:45:00Z', 2],
      ['Seoul', 'Asia/Seoul', 18.75 * HOUR, 17.5 * HOUR, '2026-12-20T09:50:00Z', 1],
    ])('opens the one that started last (%s, case %#)', (_campus, timeZone, own, shared, now, opens) => {
      const services = [zoned(1, timeZone, own), global(shared)];
      for (const order of [services, [...services].reverse()]) {
        expect(discoverNav(order, new Date(now))).toMatchObject({ href: '/services/' + opens, live: true });
      }
    });

    it('compares across a midnight that only one clock has passed', () => {
      // 12:40AM Dec 21 in Brisbane, 10:40PM Dec 20 in Manila.
      const own = zoned(1, 'Australia/Brisbane', 10, '2026-12-21');
      expect(discoverNav([own, global(22.5 * HOUR)], new Date('2026-12-20T14:40:00Z'))).toMatchObject({ href: '/services/2' });
    });
  });

  it('keeps the earlier row when two start together', () => {
    expect(discoverNav([svc(1, 700, 800), svc(2, 700, 800)], at)).toMatchObject({ href: '/services/1' });
  });

  it('opens the running service and lists all running ones', () => {
    expect(discoverNav([svc(1, 600, 780), svc(2, 700, 800), svc(3, 900, 960)], at)).toEqual({ href: '/services/2', live: true, liveIds: [1, 2] });
  });
});
