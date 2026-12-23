/**
 * Result shapes for the Key roles picker's server actions. The picker lists the role's own Rock
 * team, adds or removes one person at a time (each saved at once, undone by the opposite change),
 * and falls back to a typed name on the runsheet when Rock does not run the role (A21).
 */

export interface KeyRolePerson {
  personId: number;
  name: string;
  initials?: string;
  /** Rock holds a profile photo for this person. The picture comes from the signed-in photo route. */
  hasPhoto?: boolean;
}

/** Shown, word for word, whenever Rock did not apply a change and nothing about the role moved. */
export const KEY_ROLE_REFUSAL = 'Rock did not save this. Nothing changed.';
/** Shown when a change may have reached Rock and nothing could say what happened to it. */
export const ROLE_UNCONFIRMED = 'Could not confirm this change. Open the role again to check.';
/** Shown when the team list could not be read. Nothing is written by a read. */
export const KEY_ROLE_TEAM_UNREADABLE = 'Could not read this team from Rock.';

export type KeyRoleFailureReason =
  | 'signed-out'
  | 'unauthorized'
  | 'not-found'
  | 'invalid'
  | 'past'
  | 'not-on-team'
  | 'rock-error';

export interface KeyRoleFailure {
  status: 'failed';
  reason: KeyRoleFailureReason;
  error: string;
  /** 403 when the caller is signed out, as the other V3 writes report it. */
  httpStatus?: number;
}

/**
 * Rock does not roster this role for this runsheet (a campus that is not linked, a role Rock has no
 * slot for, or a service Rock does not run). The UI saves the typed name on the runsheet only.
 */
export interface KeyRoleUnlinked {
  status: 'unlinked';
}

export interface KeyRoleTeam {
  status: 'ok';
  roleTitle: string;
  /** Who Rock has on the role for this service now. */
  onRole: KeyRolePerson[];
  /** Active members of the role's own Rock team, by name. Never the wider campus. */
  members: KeyRolePerson[];
}

export type KeyRoleTeamResult = KeyRoleTeam | KeyRoleUnlinked | KeyRoleFailure;

export type KeyRoleChangeOp = 'add' | 'remove';

export interface KeyRoleChangeInput {
  channelId: number;
  /** The runsheet item title, e.g. `Roster: Service Director`. */
  roleTitle: string;
  op: KeyRoleChangeOp;
  personId: number;
}

export interface KeyRoleSaved {
  status: 'saved';
  /** Who Rock holds on the role after the change, read back from Rock. */
  people: KeyRolePerson[];
  /**
   * Rock holds the change, but not known to be from this save: it was already true, or a request failed
   * on the way. Undo could take back another editor's change, so it is not offered.
   */
  unchanged?: true;
}

export type KeyRoleChangeResult = KeyRoleSaved | KeyRoleUnlinked | KeyRoleFailure;
