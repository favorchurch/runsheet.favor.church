import { extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { servicePhase } from '@/v3/live-edit/lifecycle';
import type { TodayService } from '@/v3/runsheet-tab/schedule';

export interface LiveNavScope {
  path: string;
  campus: RunsheetCampusCode | null;
  serviceId?: number;
}

export type ReadLiveNav = (campus: RunsheetCampusCode) => Promise<TodayService[]>;

export function liveNavHref(
  campus: RunsheetCampusCode | null,
  selectedId: number | undefined,
  services: readonly TodayService[],
  now: Date,
): string | null {
  if (selectedId !== undefined) return '/services/' + selectedId;
  if (!campus) return null;
  // Never use the tab's ordinary upcoming/past fallback for this shortcut.
  let live: TodayService | undefined;
  for (const service of services) {
    if (extractRunsheetCampus(service.name) !== campus) continue;
    if (servicePhase(service.dateKey, service.window, readCampusClock(now, service.timeZone)) !== 'running') continue;
    if (!live || service.window.start > live.window.start) live = service;
  }
  return live ? '/services/' + live.id : null;
}
