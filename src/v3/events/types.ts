import type { ComponentType } from 'react';
import type { EventPermissions } from '@/lib/eventPermissions';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';

export type { EventPermissions };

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
