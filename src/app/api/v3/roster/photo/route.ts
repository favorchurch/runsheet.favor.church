import { teamGridPhotoId } from '@/server-actions/v3/roster/photo/places';
import { idParam, invalidPhotoRequest, photoResponse } from '../../photoRoute';

export const dynamic = 'force-dynamic';

/**
 * A person's profile photo for a team grid: `?groupId=&personId=`. Only for a person on the roster
 * grid of a team the signed-in user may read.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const groupId = idParam(searchParams.get('groupId'));
  const personId = idParam(searchParams.get('personId'));
  if (groupId === null || personId === null) return invalidPhotoRequest();
  return photoResponse('v3-viewer-roster', (viewer) => teamGridPhotoId(viewer, groupId, personId));
}
