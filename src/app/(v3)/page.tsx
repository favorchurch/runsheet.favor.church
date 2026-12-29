import type { Metadata } from 'next';
import '@/v3/home/home-day.css';
import '@/v3/roster/roster.css';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { HomeArrival } from '@/v3/arrival/home/HomeArrival';
import { inHand } from '@/v3/arrival/home/inHand';
import { loadHomeDay } from '@/v3/home/loadHomeDay';
import { loadRosterData, rosterFrame } from '@/v3/roster/loadRoster';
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
  const user = await requireV3User('/');
  const frame = rosterFrame(user, new Date());
  const assignments = loadRosterData(frame).then(
    (data) => (data.state === 'ready' ? data.assignments : null),
    () => null,
  );
  const read = loadHomeDay({ campus: frame.campus, campusName: frame.campusName, today: frame.today, assignments });
  const day = (await inHand(read)) ?? read;
  return <HomeArrival day={day} loadedAt={frame.loadedAt} campus={frame.campus} readAt={frame.version} stamp={viewerStamp(user)} />;
}
