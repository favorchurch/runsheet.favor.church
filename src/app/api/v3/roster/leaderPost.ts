import { NextResponse } from 'next/server';

/**
 * What the leader roster's POST routes share. They exist so the editor's and the grid's reads never
 * wait behind a save (Next runs a page's server actions one at a time), and so a leaving page can
 * still send its changes. Each calls the same function the server action is, so the signed-in and
 * team-lead checks are the same ones. Nothing is put in the address.
 */
const PRIVATE = { 'Cache-Control': 'private, no-store' } as const;

export const answer = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: PRIVATE });

/**
 * Whether the request comes from another origin, by the rule Next applies to server actions: the
 * `Origin` header's host against `x-forwarded-host`, else `host`. A request without an Origin is
 * let through, as Next lets an action through.
 */
export function fromAnotherOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host');
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

const STATUS: Record<string, number> = { 'signed-out': 401, 'no-person': 403, refused: 403, 'not-found': 404, invalid: 400, 'read-failed': 502 };

/** One leader POST: refuses another origin, reads the JSON body and answers with what `run` returns. */
export async function leaderPost(request: Request, run: (body: unknown) => Promise<object>): Promise<NextResponse> {
  if (fromAnotherOrigin(request)) return answer({ ok: false, kind: 'invalid', error: 'Invalid request.' }, 403);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return answer({ ok: false, kind: 'invalid', error: 'Invalid request.' }, 400);
  }
  const result = await run(body);
  const kind = (result as { kind?: string }).kind;
  return answer(result, kind ? (STATUS[kind] ?? 200) : 200);
}
