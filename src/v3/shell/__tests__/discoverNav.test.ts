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
  it('opens the running service and lists all running ones', () => {
    expect(discoverNav([svc(1, 600, 780), svc(2, 700, 800), svc(3, 900, 960)], at)).toEqual({ href: '/services/2', live: true, liveIds: [1, 2] });
  });
});
