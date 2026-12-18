import { readCampusClock } from '@/lib/runsheetLiveProgress';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { servicePhase } from '@/v3/live-edit/lifecycle';
import type { TodayService } from '@/v3/runsheet-tab/schedule';

export interface LiveNavScope {
  path: string;
  campus: RunsheetCampusCode | null;
  serviceId?: number;
}

export type ReadLiveNav = (campus: RunsheetCampusCode) => Promise<TodayService[]>;

/** The Runsheet link of the open service. `live` is true only while that exact service is running. */
export interface RunsheetNav {
  href: string;
  live: boolean;
}

/**
 * The fourth link exists only for a selected service, and always opens that service. Live is read
 * from that service's own window on its own campus clock: another service running never counts, and
 * a service missing from `services` (not read yet, or not on today's list) is not live.
 */
export function runsheetNav(
  selectedId: number | undefined,
  services: readonly TodayService[],
  now: Date,
): RunsheetNav | null {
  if (selectedId === undefined) return null;
  const service = services.find(({ id }) => id === selectedId);
  const live = service !== undefined && servicePhase(service.dateKey, service.window, readCampusClock(now, service.timeZone)) === 'running';
  return { href: '/services/' + selectedId, live };
}
