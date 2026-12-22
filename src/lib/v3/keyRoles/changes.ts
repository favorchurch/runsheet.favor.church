import { extractChannelDate } from '@/lib/runsheetDate';
import type { KeyRoleChangeOp } from './types';

/**
 * The full person list the roster write needs for one add or remove: everyone now on the role,
 * plus or minus the one person. `unchanged` is true when the change is already true in Rock.
 */
export function applyKeyRoleChange(
  currentPersonIds: readonly number[],
  op: KeyRoleChangeOp,
  personId: number,
): { personIds: number[]; unchanged: boolean } {
  const present = currentPersonIds.includes(personId);
  if (op === 'add') {
    return present
      ? { personIds: [...currentPersonIds], unchanged: true }
      : { personIds: [...currentPersonIds, personId], unchanged: false };
  }
  return present
    ? { personIds: currentPersonIds.filter((id) => id !== personId), unchanged: false }
    : { personIds: [...currentPersonIds], unchanged: true };
}

/** True when the service's date (from its title) is before today. Same rule the roster write enforces. */
export function isPastService(channelName: string, now: Date = new Date()): boolean {
  const date = extractChannelDate(channelName);
  if (!date) return false;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return date.getTime() < today.getTime();
}
