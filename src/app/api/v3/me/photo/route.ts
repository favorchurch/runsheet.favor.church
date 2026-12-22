import { NextResponse } from 'next/server';
import { signedInLeaderCandidate } from '@/server-actions/v3/roster/leader/scope/leaderScope';
import { fetchPersonPhoto, readPhotoId } from '@/server-actions/v3/roster/viewer/viewerPhoto';

export const dynamic = 'force-dynamic';

const NOT_SHARED = 'private, no-store';

/** An answer with no body. Nothing in it says whether there is a photo, or why there is none. */
function empty(status: number) {
  return new NextResponse(null, { status, headers: { 'Cache-Control': NOT_SHARED, 'X-Content-Type-Options': 'nosniff' } });
}

/**
 * The signed-in person's own profile photo, for the shell's account button, top bar and Account sheet.
 *
 * The person is the server session's. The request is never read, so a person id in the query is ignored.
 * The picture is fetched from Rock on the server and relayed; the browser never sees the Rock address,
 * key or photo id. No photo and a Rock failure are both a 404, and the shell falls back to initials.
 */
export async function GET(_request: Request) {
  const who = await signedInLeaderCandidate();
  if (!who.ok) return empty(who.kind === 'signed-out' ? 401 : 404);
  try {
    const photoId = await readPhotoId(who.personId);
    const photo = photoId === null ? null : await fetchPersonPhoto(photoId);
    if (!photo) return empty(404);
    return new NextResponse(photo.bytes, {
      status: 200,
      headers: {
        'Content-Type': photo.contentType,
        'Content-Length': String(photo.bytes.byteLength),
        'Cache-Control': 'private, max-age=900',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    // A Rock failure is not a photo. Nothing about the call is logged beyond its kind.
    console.error('[v3-me-photo] photo failed', error instanceof Error ? error.name : 'error');
    return empty(404);
  }
}
