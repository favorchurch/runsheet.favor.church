import type { AuthUser } from '@/types/AuthUser';

/** Who the access gate let in on this load. Anything kept on the device may be shown to this person only. */
export interface ConfirmedPerson {
  personId: number;
  /** Runsheet campuses this person may see, as codes, or 'ALL'. */
  campuses: readonly string[];
}

/** From the gate's own answer, never from something read on the device. Null when Rock knows no person. */
export function toConfirmedPerson(user: AuthUser): ConfirmedPerson | null {
  const personId = Number(user.contact?.id);
  if (!Number.isInteger(personId) || personId <= 0) return null;
  return { personId, campuses: user.access?.runsheetCampuses ?? [] };
}
