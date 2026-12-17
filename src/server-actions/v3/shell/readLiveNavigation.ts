'use server';

import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { fetchAllRunsheetChannels } from '@/server-actions/v3/internal/runsheetChannelList';
import { POLL_ACCESS, requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readLiveWindow } from '@/server-actions/v3/internal/liveWindowSource';
import { servicesToday, type TodayService } from '@/v3/runsheet-tab/schedule';

const CONCURRENT_WINDOWS = 4;

export async function readLiveNavigation(campus: RunsheetCampusCode): Promise<TodayService[]> {
  if (!RUNSHEET_CAMPUS_CODES.includes(campus)) return [];
  const session = await getRockSession();
  if (!assertRunsheetViewAccess(session).allowed) return [];
  const channels = (await fetchAllRunsheetChannels()).flatMap(({ Id, Name }) =>
    Number.isSafeInteger(Id) && Id > 0 && Name && !isMasterTemplateName(Name) ? [{ id: Id, name: Name.trim() }] : [],
  );
  const today = servicesToday(channels, new Date(), campus);
  const results: TodayService[] = [];

  // Scope to today's channels only. Bound concurrent cache misses; never load a full plan here.
  for (let i = 0; i < today.length; i += CONCURRENT_WINDOWS) {
    const batch = await Promise.all(today.slice(i, i + CONCURRENT_WINDOWS).map(async (service) => {
      try {
        const access = await requireV3ChannelViewAccess(service.id, POLL_ACCESS);
        if (!access.allowed || access.channelName !== service.name) return null;
        const window = await readLiveWindow(service.id, campus, access);
        return window ? { ...service, window } : null;
      } catch {
        return null;
      }
    }));
    for (const entry of batch) if (entry) results.push(entry);
  }
  return results;
}
