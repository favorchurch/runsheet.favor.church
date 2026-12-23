import { NextResponse } from 'next/server';
import { signedInLeaderCandidate } from '@/server-actions/v3/roster/leader/scope/leaderScope';
import { fetchPersonPhoto } from '@/server-actions/v3/roster/viewer/viewerPhoto';

const NOT_SHARED = { 'Cache-Control': 'private, no-store' };

const notFound = () => new NextResponse(null, { status: 404, headers: NOT_SHARED });

/** A positive id from the query, or null. */
export function idParam(value: string | null): number | null {
  return value !== null && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : null;
}

export const invalidPhotoRequest = () => NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers: NOT_SHARED });

/**
 * What the place photo routes share. `photoIdFor` is the place's check. Anything it refuses, no
 * photo, or a Rock failure is the same empty 404, so a route says nothing about who has a photo.
 * The picture is fetched from Rock on the server and relayed: the browser never sees the Rock
 * address, key or photo id, and a page falls back to initials.
 */
export async function photoResponse(label: string, photoIdFor: (viewerPersonId: number) => Promise<number | null>) {
  const who = await signedInLeaderCandidate();
  if (!who.ok) {
    const status = who.kind === 'signed-out' ? 401 : who.kind === 'no-person' ? 403 : 502;
    return NextResponse.json({ error: 'Not available.' }, { status, headers: NOT_SHARED });
  }

  try {
    const photoId = await photoIdFor(who.personId);
    const photo = photoId === null ? null : await fetchPersonPhoto(photoId);
    if (!photo) return notFound();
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
    // A Rock failure or refusal is not a photo. Nothing about the call is logged beyond its kind.
    console.error(`[${label}] photo failed`, error instanceof Error ? error.name : 'error');
    return notFound();
  }
}
