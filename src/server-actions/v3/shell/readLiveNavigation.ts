'use server';

import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { serviceWindow } from '@/v3/live-edit/lifecycle';
import { servicesToday, type TodayService } from '@/v3/runsheet-tab/schedule';

export async function readLiveNavigation(campus: RunsheetCampusCode): Promise<TodayService[]> {
  if (!RUNSHEET_CAMPUS_CODES.includes(campus)) return [];
  const list = await rockGetAvailableRunsheetChannels();
  if (!list.success) return [];

  // Use the same access checks and planned windows as the existing Live picker.
  const results = await Promise.all(
    servicesToday(list.channels, new Date(), campus).map(async (service) => {
      const result = await getServicePlan(service.id).catch(() => null);
      return result?.success
        ? { ...service, window: serviceWindow(result.plan.activities, result.plan.serviceStartMinutes) }
        : null;
    }),
  );
  return results.filter((service): service is TodayService => service !== null);
}
