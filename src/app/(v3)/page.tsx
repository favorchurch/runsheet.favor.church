import type { Metadata } from 'next';
import '@/v3/home/home-day.css';
import '@/v3/roster/roster.css';
import { HomeDayScreen } from '@/v3/home/HomeDayScreen';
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
 * loading.tsx is the first frame while these reads run.
 */
export default async function HomePage() {
  const user = await requireV3User('/');
  const frame = rosterFrame(user, new Date());
  const assignments = loadRosterData(frame).then(
    (data) => (data.state === 'ready' ? data.assignments : null),
    () => null,
  );
  const day = await loadHomeDay({ campus: frame.campus, campusName: frame.campusName, today: frame.today, assignments });
  return <HomeDayScreen day={day} loadedAt={frame.loadedAt} campus={frame.campus} />;
}
