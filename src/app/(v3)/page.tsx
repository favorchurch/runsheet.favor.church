import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import '@/v3/home/home-day.css';
import '@/v3/roster/roster.css';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { needsResponseCount } from '@/lib/v3/roster/rosterModel';
import { HomeArrival } from '@/v3/arrival/home/HomeArrival';
import { inHand } from '@/v3/arrival/home/inHand';
import { loadHomeDay } from '@/v3/home/loadHomeDay';
import { loadRosterData, rosterFrame } from '@/v3/roster/loadRoster';
import { RosterCountReport } from '@/v3/shell/RosterCountReport';
import { requireV3User } from '@/v3/signin/gate';

// The next service day and its rundowns are read per request for the signed-in person.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Home' };

/**
 * Home (R1): the next service day for the person's campus. The gate runs first and decides who may
 * read anything. The campus and its local date come from the person and the clock; the Services list
 * (with every visibility rule) picks the day, and each card's rundown is read through its runsheet's
 * own view check. The person's roster, read alongside, only says whether they serve on each service.
 * The page does not wait for a slow day: it goes at once and the day follows, so the saved Home can
 * show meanwhile (issue 624).
 */
export default async function HomePage() {
  // Before the session is read, as in the layout.
  const readAt = new Date().toISOString();
  const user = await requireV3User('/');
  const frame = rosterFrame(user, new Date());
  const assignments = loadRosterData(frame).then(
    (data) => (data.state === 'ready' ? data.assignments : null),
    () => null,
  );
  const read = loadHomeDay({ campus: frame.campus, campusName: frame.campusName, today: frame.today, assignments }).catch(
    (error: unknown): HomeDay => {
      unstable_rethrow(error);
      // Home's own error, so a saved Home on screen says it is not current.
      return { state: 'error', campusName: frame.campusName };
    },
  );
  const day = (await inHand(read)) ?? read;
  const personId = Number(user.contact?.id) || null;
  return (
    <>
      <HomeArrival day={day} loadedAt={frame.loadedAt} campus={frame.campus} readAt={readAt} stamp={viewerStamp(user)} />
      {personId ? (
        // The same roster read gives the Roster badge its number, with nothing more asked of Rock (issue 654).
        <RosterCountReport personId={personId} count={assignments.then((list) => list && needsResponseCount(list, new Date()))} readAt={frame.version} />
      ) : null}
    </>
  );
}
