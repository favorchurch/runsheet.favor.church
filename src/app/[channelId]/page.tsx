import { notFound, redirect } from 'next/navigation';
import { requireServerSession } from '@/auth0-hooks/server/getServerSession';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ channelId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

/** Channel ids are positive Rock ids: no leading zero, at most nine digits (inside int32). */
const CHANNEL_ID = /^[1-9]\d{0,8}$/;

function queryString(params: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item);
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}

/**
 * Legacy runsheet links (/123) now open the V3 service workspace at /services/123, keeping their
 * query. The session is required here before redirecting, and /services/[channelId] enforces
 * campus, Grow and Kids access on the server, so the redirect grants nothing by itself. Anything
 * that is not a channel id is not a page: the old landing stays reachable only through /create.
 */
export default async function LegacyRunsheetRedirect({ params, searchParams }: PageProps) {
  const { channelId } = await params;
  if (!CHANNEL_ID.test(channelId)) notFound();

  await requireServerSession();
  redirect(`/services/${channelId}${queryString((await searchParams) ?? {})}`);
}
