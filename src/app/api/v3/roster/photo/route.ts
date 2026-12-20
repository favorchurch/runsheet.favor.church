import { NextResponse } from 'next/server';
import { signedInLeaderCandidate } from '@/server-actions/v3/roster/leader/scope/leaderScope';
import { resolveViewerTeam } from '@/server-actions/v3/roster/viewer/viewerScope';
import { fetchPersonPhoto, isOnTeamGrid, readPhotoId } from '@/server-actions/v3/roster/viewer/viewerPhoto';

export const dynamic = 'force-dynamic';

const POSITIVE_INT = /^[1-9]\d{0,9}$/;

const notFound = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });

/**
 * A person's profile photo for the read-only team grid: `?groupId=&personId=`.
 *
 * Only a signed-in Runsheet user gets an answer, and only for a person on the
 * roster grid of a team that user may read. Anything else is a 404 with the
 * same body, whether the team is not theirs, the person is not on it, or there
 * is no photo, so the route says nothing about who has one. The picture is
 * fetched from Rock on the server and relayed. The browser sees only this
 * route, never the Rock address or key, and a page falls back to initials on 404.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const groupParam = searchParams.get('groupId') ?? '';
  const personParam = searchParams.get('personId') ?? '';
  if (!POSITIVE_INT.test(groupParam) || !POSITIVE_INT.test(personParam)) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });
  }
  const groupId = Number(groupParam);
  const personId = Number(personParam);

  const who = await signedInLeaderCandidate();
  if (!who.ok) {
    const status = who.kind === 'signed-out' ? 401 : who.kind === 'no-person' ? 403 : 502;
    return NextResponse.json({ error: 'Not available.' }, { status, headers: { 'Cache-Control': 'private, no-store' } });
  }

  try {
    const team = await resolveViewerTeam(who.personId, groupId);
    if (!team || !(await isOnTeamGrid(team.team, personId))) return notFound();
    const photoId = await readPhotoId(personId);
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
    // A Rock failure or refusal is not a photo: the grid shows initials. Nothing about the call is logged beyond its kind.
    console.error('[v3-viewer-roster] photo failed', error instanceof Error ? error.name : 'error');
    return notFound();
  }
}
