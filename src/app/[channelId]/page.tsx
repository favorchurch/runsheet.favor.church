import { notFound, redirect } from 'next/navigation';
import { requireServerSession } from '@/auth0-hooks/server/getServerSession';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ channelId: string }>;
}

/**
 * Legacy runsheet links (/123) now open the V3 service workspace at /services/123. The session is
 * required here before redirecting, and /services/[channelId] enforces campus, Grow and Kids
 * access on the server, so the redirect grants nothing by itself. Anything that is not a channel id
 * is not a page: the old landing stays reachable only through /create.
 */
export default async function LegacyRunsheetRedirect({ params }: PageProps) {
  const { channelId } = await params;
  if (!/^[1-9]\d{0,9}$/.test(channelId)) notFound();

  await requireServerSession();
  redirect(`/services/${channelId}`);
}
