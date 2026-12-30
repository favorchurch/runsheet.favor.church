import { hasGrowRole } from '@/lib/permissions';
import type { AuthUser } from '@/types/AuthUser';

/**
 * Whether Home loads this person's runsheets ahead (issue 644). Not for a Grow role: the live access check of
 * each runsheet then also reads /Schedules, which is one read a service over the agreed limit. To load ahead for
 * them too, remove this file and the `loadAhead` prop.
 */
export function mayLoadAhead(user: AuthUser | null | undefined): boolean {
  return !hasGrowRole(user);
}
