import { canUserEditRunsheet, hasFullEditorRole } from '@/lib/permissions';
import {
  ALL_CAMPUSES,
  RUNSHEET_CAMPUS_CODES,
  type RunsheetCampusCode,
} from '@/lib/runsheetCampus';
import { runsheetEditCampuses, runsheetHomeCampus, runsheetViewCampusScope } from '@/lib/runsheetChannelAccess';
import type { AuthUser } from '@/types/AuthUser';

/**
 * Campuses the signed-in editor may create a special event for (or suggest for, from a view scope).
 * Fails closed when the scope is missing or empty.
 */
export function allowedEventCampuses(runsheetCampuses: string[] | undefined): RunsheetCampusCode[] {
  if (!runsheetCampuses?.length) return [];
  if (runsheetCampuses.includes(ALL_CAMPUSES)) return [...RUNSHEET_CAMPUS_CODES];
  return RUNSHEET_CAMPUS_CODES.filter((code) => runsheetCampuses.includes(code));
}

/** The access facts the #149 event entries depend on, read with the shared permission helpers. */
export interface EventAccessFacts {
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

/** Reads the event access facts from the signed-in person with the shared permission helpers. */
export function eventAccessFacts(user: AuthUser | undefined): EventAccessFacts {
  return {
    fullEditor: hasFullEditorRole(user),
    canEdit: canUserEditRunsheet(user),
    viewScope: runsheetViewCampusScope(user),
    editScope: runsheetEditCampuses(user),
    homeCampus: runsheetHomeCampus(user),
  };
}

/** Which #149 event entries a person gets. */
export interface EventPermissions {
  /** Campuses this viewer may suggest events for. Empty hides Suggest an event. */
  suggestCampuses: RunsheetCampusCode[];
  /** Campuses this editor may review suggestions for. Empty hides the review panel and link. */
  reviewCampuses: RunsheetCampusCode[];
  /** Special event create. */
  canCreateEvent: boolean;
  /** The edit scope CreateEventForm takes. */
  createScope: string[];
  homeCampus: RunsheetCampusCode | null;
}

export const NO_EVENT_PERMISSIONS: EventPermissions = {
  suggestCampuses: [],
  reviewCampuses: [],
  canCreateEvent: false,
  createScope: [],
  homeCampus: null,
};

/**
 * The one event permission rule, shared by the classic RunsheetManager and the V3 event entries.
 * Full editors create and review for their edit campuses; everyone else (Grow editors, viewers)
 * may only suggest, for the campuses they view. Every server action still checks its own access.
 */
export function eventPermissions(access?: EventAccessFacts | null): EventPermissions {
  if (!access) return NO_EVENT_PERMISSIONS;
  const growOnly = !access.fullEditor;
  return {
    suggestCampuses: growOnly ? allowedEventCampuses(access.viewScope) : [],
    reviewCampuses: growOnly ? [] : allowedEventCampuses(access.editScope),
    canCreateEvent: access.canEdit && !growOnly && access.editScope.length > 0,
    createScope: access.editScope,
    homeCampus: access.homeCampus,
  };
}
