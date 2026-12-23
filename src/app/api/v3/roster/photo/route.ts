import { rangeError } from '@/lib/v3/roster/rosterModel';
import { teamGridPhotoId } from '@/server-actions/v3/roster/photo/places';
import { idParam, invalidPhotoRequest, photoResponse } from '../../photoRoute';

export const dynamic = 'force-dynamic';

/**
 * A person's profile photo for a team grid: `?groupId=&personId=`, and `&from=` from the read-only
 * grid's window. Only for a person on the roster grid of a team the signed-in user may read.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const groupId = idParam(searchParams.get('groupId'));
  const personId = idParam(searchParams.get('personId'));
  const from = searchParams.get('from');
  if (groupId === null || personId === null || (from !== null && rangeError(from, from) !== null)) {
    return invalidPhotoRequest();
  }
  return photoResponse('v3-viewer-roster', (viewer) => teamGridPhotoId(viewer, groupId, personId, from));
}
