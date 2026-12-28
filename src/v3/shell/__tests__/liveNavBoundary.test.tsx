/** @jest-environment jsdom */
/** Issue 543 D: the live link's own timer, across the midnight that begins or ends a service's date. */
import { act, renderHook } from '@testing-library/react';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { useLiveNavigation } from '../useLiveNavigation';

const base: TodayService = {
  id: 10, name: 'MNL Service // December 20, 2026 // 12:30AM', title: 'Service', dateKey: '2026-12-20',
  timeZone: 'Asia/Manila', campusName: 'Manila', window: { start: -30, end: 90 },
};

/** One read answers and no later one does, so only the window's own timer can change what shows. */
async function open(service: TodayService, at: string) {
  jest.useFakeTimers().setSystemTime(new Date(at));
  const read = jest.fn<Promise<TodayService[]>, []>().mockReturnValue(new Promise(() => {}));
  read.mockResolvedValueOnce([service]);
  const hook = renderHook(() => useLiveNavigation(read, 'MNL', service.id));
  await act(async () => {});
  return hook;
}

const minutes = (count: number) => act(async () => void (await jest.advanceTimersByTimeAsync(count * 60_000)));

afterEach(() => jest.useRealTimers());

it('wakes at a prep start on the evening before', async () => {
  const hook = await open(base, '2026-12-19T23:00:00+08:00');
  expect(hook.result.current.nav?.live).toBe(false);
  await minutes(29);
  expect(hook.result.current.nav?.live).toBe(false);
  await minutes(1);
  expect(hook.result.current.nav?.live).toBe(true);
});

it('wakes at a planned end past midnight', async () => {
  const late = { ...base, name: 'MNL Service // December 20, 2026 // 11PM', window: { start: 1320, end: 1470 } };
  const hook = await open(late, '2026-12-21T00:15:00+08:00');
  expect(hook.result.current.nav?.live).toBe(true);
  await minutes(14);
  expect(hook.result.current.nav?.live).toBe(true);
  await minutes(1);
  expect(hook.result.current.nav?.live).toBe(false);
});
