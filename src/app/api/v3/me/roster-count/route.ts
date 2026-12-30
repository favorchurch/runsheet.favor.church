import { NextResponse } from 'next/server';
import { getRosterCount } from '@/server-actions/v3/roster/rosterActions';
import { NO_PERSON, SIGNED_OUT } from '@/v3/roster/responseMessages';

export const dynamic = 'force-dynamic';

const PRIVATE = { 'Cache-Control': 'private, no-store' } as const;
const STATUS: Record<string, number> = { [SIGNED_OUT]: 401, [NO_PERSON]: 403 };

/**
 * The signed-in person's number for the Roster badge (issue 654). A route, not a server action: Next runs a
 * page's actions one at a time, and the badge must never hold up a save or a tab. The person is the server
 * session's; the request is never read.
 */
export async function GET() {
  const result = await getRosterCount();
  if (!result.success) return new NextResponse(null, { status: STATUS[result.error] ?? 502, headers: PRIVATE });
  const { personId, count, readAt } = result;
  return NextResponse.json({ personId, count, readAt }, { headers: PRIVATE });
}
