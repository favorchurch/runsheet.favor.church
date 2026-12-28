'use server';

import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { sessionOrSignedOut } from '@/lib/signedOut';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { servicePhase } from '@/v3/live-edit/lifecycle';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { fetchAllRunsheetChannels } from '@/server-actions/v3/internal/runsheetChannelList';
import { POLL_ACCESS, requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readLiveWindow } from '@/server-actions/v3/internal/liveWindowSource';
import { isCurrent, servicesNear, servicesToday, type TodayService } from '@/v3/runsheet-tab/schedule';

const CONCURRENT_WINDOWS = 4;

type CandidateRead =
  | { status: 'verified'; service: TodayService }
  | { status: 'absent' | 'retry' };

/** A cached name can lag a rename. Re-check authorization uncached without using the old window. */
async function checkChangedCandidate(channelId: number): Promise<CandidateRead> {
  const current = await requireV3ChannelViewAccess(channelId);
  return { status: !current.allowed && current.notFound ? 'absent' : 'retry' };
}

async function checkLiveCandidate(service: Omit<TodayService, 'window'>, campus: RunsheetCampusCode): Promise<CandidateRead> {
  try {
    const access = await requireV3ChannelViewAccess(service.id, POLL_ACCESS);
    if (!access.allowed) return { status: access.notFound ? 'absent' : 'retry' };
    if (access.channelName !== service.name) return await checkChangedCandidate(service.id);
    const window = await readLiveWindow(service.id, campus, access);
    return window ? { status: 'verified', service: { ...service, window } } : await checkChangedCandidate(service.id);
  } catch {
    return { status: 'retry' };
  }
}

export async function readLiveNavigation(campus: RunsheetCampusCode): Promise<TodayService[]> {
  if (!RUNSHEET_CAMPUS_CODES.includes(campus)) return [];
  // A signed-out poll shows no live services instead of failing the page's request.
  const session = await sessionOrSignedOut(getRockSession);
  if (!session || !assertRunsheetViewAccess(session).allowed) return [];
  const channels = (await fetchAllRunsheetChannels()).flatMap(({ Id, Name }) =>
    Number.isSafeInteger(Id) && Id > 0 && Name && !isMasterTemplateName(Name) ? [{ id: Id, name: Name.trim() }] : [],
  );
  const now = new Date();
  const candidates = [...servicesToday(channels, now, campus), ...servicesNear(channels, now, campus)];
  const results: TodayService[] = [];
  let unverified = false;

  // Scope to today's channels and those a midnight may reach. Bound concurrent cache misses; never
  // load a full plan here.
  for (let i = 0; i < candidates.length; i += CONCURRENT_WINDOWS) {
    const batch = await Promise.all(candidates.slice(i, i + CONCURRENT_WINDOWS).map((service) => checkLiveCandidate(service, campus)));
    for (const entry of batch) {
      if (entry.status === 'verified') results.push(entry.service);
      else if (entry.status === 'retry') unverified = true;
    }
  }
  // A failed candidate may be the correct live service. Never select from an incomplete set;
  // the client discards this read and retries promptly instead of showing an unverified shortcut.
  if (unverified) throw new Error('Could not verify live service windows.');
  // Of the neighbouring days, keep what runs now and a prep still to come this evening.
  return results.filter((service) =>
    isCurrent(service, now) ||
    (service.window.start < 0 && servicePhase(service.dateKey, service.window, readCampusClock(now, service.timeZone)) === 'upcoming'),
  );
}
