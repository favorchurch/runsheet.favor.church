import { get, issueSignedToken, presignUrl } from '@vercel/blob';
import { NextResponse } from 'next/server';
import { tutorialsEnabled } from '@/lib/v3/tutorials/flag';
import { tutorialKeys } from '@/lib/v3/tutorials/manifest';
import { resolveV3Gate } from '@/v3/signin/gate';

export const dynamic = 'force-dynamic';

/** Long enough to watch the longest video with pauses: the browser keeps reading from the one link it was given. */
const LINK_MS = 60 * 60 * 1000;
const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

const empty = (status: number) => new NextResponse(null, { status, headers: HEADERS });

/**
 * One tutorial file, for people who are let into Runsheet. The files sit in a private store: this answers with a link to
 * the store that stops working after an hour, so video bytes and seeking never pass through the app. Captions are sent
 * from here, because a browser only loads a caption track from the page's own address.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  if (!tutorialsEnabled()) return empty(404);
  const gate = await resolveV3Gate();
  if (gate.state === 'signedOut') return empty(401);
  if (gate.state !== 'allowed') return empty(gate.state === 'failed' ? 503 : 403);

  const pathname = (await params).key.join('/');
  if (!tutorialKeys().has(pathname)) return empty(404);
  try {
    if (pathname.endsWith('.vtt')) {
      const captions = await get(pathname, { access: 'private' });
      if (!captions?.stream) return empty(404);
      return new NextResponse(captions.stream, { headers: { ...HEADERS, 'Content-Type': 'text/vtt; charset=utf-8' } });
    }
    const validUntil = Date.now() + LINK_MS;
    const token = await issueSignedToken({ pathname, operations: ['get'], validUntil });
    const { presignedUrl } = await presignUrl(token, { operation: 'get', pathname, access: 'private', validUntil });
    return NextResponse.redirect(presignedUrl, { status: 302, headers: HEADERS });
  } catch (error) {
    // The link itself is a secret: only the kind of failure is logged.
    console.error('[tutorials] file link failed', error instanceof Error ? error.name : 'error');
    return empty(502);
  }
}
