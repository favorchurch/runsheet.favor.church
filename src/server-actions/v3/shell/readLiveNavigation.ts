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

type CandidateRead =
  | { status: 'verified'; service: TodayService }
  | { status: 'absent' | 'retry' };

async function checkLiveCandidate(service: Omit<TodayService, 'window'>, campus: RunsheetCampusCode): Promise<CandidateRead> {
  try {
    const access = await requireV3ChannelViewAccess(service.id, POLL_ACCESS);
    if (!access.allowed) return { status: access.notFound ? 'absent' : 'retry' };
    if (access.channelName !== service.name) return { status: 'retry' };
    const window = await readLiveWindow(service.id, campus, access);
    return window ? { status: 'verified', service: { ...service, window } } : { status: 'retry' };
  } catch {
    return { status: 'retry' };
  }
}

export async function readLiveNavigation(campus: RunsheetCampusCode): Promise<TodayService[]> {
  if (!RUNSHEET_CAMPUS_CODES.includes(campus)) return [];
  const session = await getRockSession();
  if (!assertRunsheetViewAccess(session).allowed) return [];
  const channels = (await fetchAllRunsheetChannels()).flatMap(({ Id, Name }) =>
    Number.isSafeInteger(Id) && Id > 0 && Name && !isMasterTemplateName(Name) ? [{ id: Id, name: Name.trim() }] : [],
  );
  const today = servicesToday(channels, new Date(), campus);
  const results: TodayService[] = [];
  let unverified = false;

  // Scope to today's channels only. Bound concurrent cache misses; never load a full plan here.
  for (let i = 0; i < today.length; i += CONCURRENT_WINDOWS) {
    const batch = await Promise.all(today.slice(i, i + CONCURRENT_WINDOWS).map((service) => checkLiveCandidate(service, campus)));
    for (const entry of batch) {
      if (entry.status === 'verified') results.push(entry.service);
      else if (entry.status === 'retry') unverified = true;
    }
  }
  // A successful partial list already refreshes promptly. An empty, uncertain list must not be
  // treated as a confirmed empty service day, and must never disclose an unverified service.
  if (!results.length && unverified) throw new Error('Could not verify live service windows.');
  return results;
}
