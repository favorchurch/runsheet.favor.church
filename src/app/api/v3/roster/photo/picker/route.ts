import { pickerPhotoId } from '@/server-actions/v3/roster/photo/places';
import { idParam, invalidPhotoRequest, photoResponse } from '../../../photoRoute';

export const dynamic = 'force-dynamic';

/**
 * A person's profile photo for the leader's picker: `?groupId=&personId=`. Only for an active member
 * of a team the signed-in user leads. A guest found by search gets the same empty 404 as anyone else.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const groupId = idParam(searchParams.get('groupId'));
  const personId = idParam(searchParams.get('personId'));
  if (groupId === null || personId === null) return invalidPhotoRequest();
  return photoResponse('v3-leader-roster', (viewer) => pickerPhotoId(viewer, groupId, personId));
}
