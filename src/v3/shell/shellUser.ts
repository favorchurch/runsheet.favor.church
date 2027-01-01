import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { AuthUser } from '@/types/AuthUser';

/** What the shell shows about the signed-in person: rail account button, header avatar, Account. */
export interface ShellUser {
  name: string;
  initials: string;
  /** Home campus name, e.g. "Manila". Empty when it cannot be told. */
  campus: string;
  email?: string;
  /** The signed-in person's own photo address. Left out when the person is not known. */
  photo?: string;
  /** Nobody is confirmed yet: "Signing in" stands where the person goes, and every other field is empty. */
  pending?: true;
}

/** The shell's person while the sign-in or the access check runs. */
export const NOBODY_YET: ShellUser = { name: '', initials: '', campus: '', pending: true };

const CAMPUS_NAMES: Record<RunsheetCampusCode, string> = { MNL: 'Manila', BNE: 'Brisbane', SEL: 'Seoul' };

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return `${first}${last}`.toUpperCase();
}

export function toShellUser(user: AuthUser): ShellUser {
  const contact = user.contact;
  const fromParts = [contact?.nickName || contact?.firstName, contact?.lastName].filter(Boolean).join(' ');
  const email = user.email || contact?.email || undefined;
  const name = contact?.fullName || fromParts || user.name || email || 'Signed in';
  const code = runsheetHomeCampus(user);
  const personId = Number(contact?.id);
  return {
    name,
    initials: initialsOf(name),
    campus: code ? CAMPUS_NAMES[code] : '',
    email,
    // The v value only keeps browser cache entries apart by person. The route takes the person from the session.
    ...(Number.isInteger(personId) && personId > 0 ? { photo: `/api/v3/me/photo?v=${personId}` } : {}),
  };
}

