import { VITAL_ROLES } from '@/lib/eventTeamRoster';
import { keyRolePhotoId } from '@/server-actions/v3/roster/photo/places';
import { idParam, invalidPhotoRequest, photoResponse } from '../../photoRoute';

export const dynamic = 'force-dynamic';

/**
 * A person's profile photo for a service's Key roles: `?channelId=&personId=`, and `&role=` from the
 * role picker. Only for a person Rock has on a key role of a service the signed-in user can open, or,
 * with a role, a member of that role's team for someone who may edit the service's key roles.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const channelId = idParam(searchParams.get('channelId'));
  const personId = idParam(searchParams.get('personId'));
  const role = searchParams.get('role');
  if (channelId === null || personId === null || (role !== null && !(VITAL_ROLES as readonly string[]).includes(role))) {
    return invalidPhotoRequest();
  }
  return photoResponse('v3-key-roles', (viewer) => keyRolePhotoId(viewer, channelId, personId, role));
}
