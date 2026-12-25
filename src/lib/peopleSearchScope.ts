/**
 * Whose names a person search may return (issue 403). No rule of its own: the
 * campuses are the ones the session may plan runsheets for.
 */
import { hasFullEditorRole } from '@/lib/permissions';
import { ROCK_CAMPUS_CODES } from '@/lib/rosterAccess';
import { ALL_CAMPUSES } from '@/lib/runsheetCampus';
import { runsheetEditCampuses, type ChannelAccessSession } from '@/lib/runsheetChannelAccess';
import { plannerCampuses } from '@/lib/v3/services/servicePermissions';

/** `ALL_CAMPUSES` for a Global editor, otherwise the Rock campus ids to search. An empty list means nobody. */
export function peopleSearchScope(session: ChannelAccessSession): typeof ALL_CAMPUSES | number[] {
  if (hasFullEditorRole(session) && runsheetEditCampuses(session).includes(ALL_CAMPUSES)) return ALL_CAMPUSES;

  const campuses = plannerCampuses(session);
  return Object.entries(ROCK_CAMPUS_CODES)
    .filter(([, code]) => campuses.includes(code))
    .map(([id]) => Number(id));
}
