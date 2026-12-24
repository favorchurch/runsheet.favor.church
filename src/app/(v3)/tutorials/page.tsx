import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { canUserEditRunsheet } from '@/lib/permissions';
import { tutorialsEnabled } from '@/lib/v3/tutorials/flag';
import { tutorialsFor } from '@/lib/v3/tutorials/manifest';
import { loadLeaderScope } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';
import { TutorialsScreen } from '@/v3/tutorials/TutorialsScreen';
import '@/v3/roster/leader/leader.css';
import '@/v3/tutorials/tutorials.css';

// Who the person is decides which tutorials show, so this is read per request.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Tutorials' };

/**
 * Tutorials (runsheet#483): videos, clips and slides for what this person can do. `?chapter=<id>` opens one clip.
 * When Rock cannot say who leads a team, the team leader tutorial shows: it holds practice data only.
 */
export default async function TutorialsPage({ searchParams }: { searchParams: Promise<{ chapter?: string | string[] }> }) {
  if (!tutorialsEnabled()) notFound();
  const raw = (await searchParams).chapter;
  const chapter = Array.isArray(raw) ? raw[0] : raw;
  const user = await requireV3User(chapter ? `/tutorials?chapter=${encodeURIComponent(chapter)}` : '/tutorials');
  const scope = await loadLeaderScope();
  const roster = !scope?.ok || scope.data.teams.length > 0;
  return <TutorialsScreen tutorials={tutorialsFor({ roster, edit: canUserEditRunsheet(user) })} openChapter={chapter} />;
}
