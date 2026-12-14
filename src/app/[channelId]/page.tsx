import { notFound, redirect } from 'next/navigation';
import { requireServerSession } from '@/auth0-hooks/server/getServerSession';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ channelId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

/** Rock ids are Postgres int4 columns, so a channel id is a positive int4 with no leading zero. */
const PG_INT4_MAX = 2_147_483_647;
const CHANNEL_ID = /^[1-9]\d{0,9}$/;

function isChannelId(value: string): boolean {
  return CHANNEL_ID.test(value) && Number(value) <= PG_INT4_MAX;
}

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
  if (!isChannelId(channelId)) notFound();

  await requireServerSession();
  redirect(`/services/${channelId}${queryString((await searchParams) ?? {})}`);
}
