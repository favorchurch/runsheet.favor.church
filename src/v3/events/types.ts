import type { ComponentType } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';

/** Which #149 event entries a person gets, derived from EventAccess with the classic rules. */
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

/**
 * The event entry components, handed to a screen by its page client. Screens import only these
 * types, so they (and their fixtures and tests) never load the classic forms or their server actions.
 */
export interface EventEntryUi {
  SuggestEventEntry: ComponentType<{ permissions: EventPermissions }>;
  SpecialEventEntry: ComponentType<{ permissions: EventPermissions }>;
  PendingSuggestionsPanel: ComponentType<{ permissions: EventPermissions; campus: RunsheetCampusCode | null }>;
  PendingSuggestionsLink: ComponentType<{ permissions: EventPermissions }>;
}

export interface ScreenEvents {
  permissions: EventPermissions;
  ui: EventEntryUi;
}
