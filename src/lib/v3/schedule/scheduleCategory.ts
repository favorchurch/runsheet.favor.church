/**
 * Where a schedule created in Runsheet is filed in Rock (F1), and which
 * categories the V3 schedule picker searches. Both use the campus type folder
 * Runsheet's existing schedule search starts from (`scheduleRootsForCategory`):
 * the search covers that folder and everything under it, so a schedule filed
 * directly in the folder is found by both the V3 picker and the legacy form.
 */
import {
  CAMPUS_EVENT_SCHEDULE_ROOT_IDS,
  CAMPUS_KIDS_SCHEDULE_ROOT_IDS,
  CAMPUS_SUNDAY_SCHEDULE_ROOT_IDS,
  CAMPUS_YOUTH_SCHEDULE_ROOT_IDS,
} from '@/lib/scheduleCategoryTree';
import { GROW_SCHEDULE_CATEGORY_ID } from '@/lib/growRunsheets';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';

/** The New service "Type" choices. Grow is offered to Grow editors only (F5). */
export type ServiceType = 'sunday' | 'youth' | 'kids' | 'events' | 'grow';

export const SERVICE_TYPES: readonly ServiceType[] = ['sunday', 'youth', 'kids', 'events', 'grow'];

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  sunday: 'Sunday services',
  youth: 'Youth services',
  kids: 'Kids services',
  events: 'Events',
  grow: 'Grow',
};

export function isServiceType(value: unknown): value is ServiceType {
  return typeof value === 'string' && (SERVICE_TYPES as readonly string[]).includes(value);
}

const ROOTS: Record<Exclude<ServiceType, 'grow'>, Record<RunsheetCampusCode, number>> = {
  sunday: CAMPUS_SUNDAY_SCHEDULE_ROOT_IDS,
  youth: CAMPUS_YOUTH_SCHEDULE_ROOT_IDS,
  kids: CAMPUS_KIDS_SCHEDULE_ROOT_IDS,
  events: CAMPUS_EVENT_SCHEDULE_ROOT_IDS,
};

/**
 * The schedule category the picker searches from for a campus and type.
 * Grow keeps its own Rock category (Grow Courses, Manila only), so it has a
 * root only for MNL.
 */
export function scheduleSearchRoot(campus: RunsheetCampusCode, type: ServiceType): number | null {
  if (type === 'grow') return campus === 'MNL' ? GROW_SCHEDULE_CATEGORY_ID : null;
  return ROOTS[type][campus];
}

/**
 * CategoryId for a new schedule. Grow returns null: a Grow Courses schedule is
 * a course topic that the Grow sync expands into one runsheet per occurrence,
 * so new ones stay in Rock and RSVP rather than this form.
 */
export function newScheduleCategoryId(campus: RunsheetCampusCode, type: ServiceType): number | null {
  return type === 'grow' ? null : ROOTS[type][campus];
}
