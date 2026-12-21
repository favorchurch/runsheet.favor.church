import type { RunsheetCampusCode } from '@/lib/runsheetCampus';

export interface GlobalSchedule {
  id: number;
  name: string;
  categoryId: number;
  iCalendarContent: string;
  weeklyTimeOfDay?: string | null;
  effectiveStartDate?: string | null;
  effectiveEndDate?: string | null;
  description?: string | null;
}

export interface GlobalEventOccurrence {
  scheduleId: number;
  scheduleName: string;
  /** Occurrence date in Asia/Manila (YYYY-MM-DD). */
  manilaDate: string;
  /** Start time in Asia/Manila as HH:MM:SS (24h). */
  manilaTime24: string;
  /** Start time in Asia/Manila in Favor format (e.g. "6PM", "6:30PM"). */
  manilaTimeLabel: string;
  /** Deterministic ContentChannel Guid for (scheduleId, manilaDate). */
  guid: string;
  /** Existing runsheet channel Id if already created, else null. */
  runsheetId: number | null;
  /** Existing runsheet channel title if already created, else null. */
  runsheetTitle: string | null;
  /** Display name of the editor who created the runsheet, if recorded. */
  createdBy: string | null;
  canEdit: boolean;
  youServe: boolean;
}

export interface GlobalTemplateOption {
  id: number;
  name: string;
  type: string;
  isDefault: boolean;
}

export interface GlobalTemplateGroup {
  campus: RunsheetCampusCode;
  templates: GlobalTemplateOption[];
}
