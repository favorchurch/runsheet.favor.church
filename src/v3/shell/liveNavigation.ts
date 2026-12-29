import { readCampusClock } from '@/lib/runsheetLiveProgress';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { servicePhase } from '@/v3/live-edit/lifecycle';
import { startMoment, type TodayService } from '@/v3/runsheet-tab/schedule';

export interface LiveNavScope {
  path: string;
  campus: RunsheetCampusCode | null;
  serviceId?: number;
  /** No service is selected (Home): read the campus's services and surface any that is running. */
  discover?: boolean;
}

export type ReadLiveNav = (campus: RunsheetCampusCode) => Promise<TodayService[]>;

/** The Runsheet link of the open service. `live` is true only while that exact service is running. */
export interface RunsheetNav {
  href: string;
  live: boolean;
  /** Every service running now, so a page can mark its own cards. */
  liveIds: readonly number[];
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
  return { href: '/services/' + selectedId, live, liveIds: live ? [selectedId] : [] };
}

/**
 * With no service selected (Home) the Runsheet link exists only while a service is running, and then
 * opens it. When two run at once the one whose window started last wins, also when
 * they are on different clocks (a campus service and a Global one).
 */
export function discoverNav(services: readonly TodayService[], now: Date): RunsheetNav | null {
  const running = services.filter(
    (service) => servicePhase(service.dateKey, service.window, readCampusClock(now, service.timeZone)) === 'running',
  );
  if (running.length === 0) return null;
  const chosen = running.reduce((kept, service) => (startMoment(service) > startMoment(kept) ? service : kept));
  return { href: '/services/' + chosen.id, live: true, liveIds: running.map(({ id }) => id) };
}
