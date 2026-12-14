import { canUserEditRunsheet, hasFullEditorRole } from '@/lib/permissions';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { runsheetEditCampuses, runsheetHomeCampus, runsheetViewCampusScope } from '@/lib/runsheetChannelAccess';
import type { AuthUser } from '@/types/AuthUser';

/**
 * What the #149 event entries need to know about the signed-in person, read on the server from the
 * same helpers the classic RunsheetManager uses. Plain data, so a page can hand it to a client screen.
 * Every server action still checks its own access; this only decides which entries show.
 */
export interface EventAccess {
  /** hasFullEditorRole: full runsheet editors create and review; everyone else may suggest. */
  fullEditor: boolean;
  /** canUserEditRunsheet. */
  canEdit: boolean;
  /** runsheetViewCampusScope: campuses this person may suggest events for. */
  viewScope: string[];
  /** runsheetEditCampuses: campuses this person may create events for and review suggestions on. */
  editScope: string[];
  homeCampus: RunsheetCampusCode | null;
}

export function eventAccess(user: AuthUser): EventAccess {
  return {
    fullEditor: hasFullEditorRole(user),
    canEdit: canUserEditRunsheet(user),
    viewScope: runsheetViewCampusScope(user),
    editScope: runsheetEditCampuses(user),
    homeCampus: runsheetHomeCampus(user),
  };
}
