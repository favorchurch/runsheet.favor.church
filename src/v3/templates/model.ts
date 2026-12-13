/**
 * View model for the Templates section, the template forms and the template More menu. Pure.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { TEMPLATE_TYPE_LABELS, type TemplateType } from '@/lib/v3/templates/model';
import { CAMPUS_NAMES, formatDayMonth } from '@/v3/services/model';

export { TEMPLATE_TYPE_LABELS };

/** A template row as the Services screen and the workspace menu use it. */
export interface TemplateView {
  id: number;
  name: string;
  campus: RunsheetCampusCode;
  type: TemplateType;
  /** The default for new runsheets of its campus and type. */
  isDefault: boolean;
  /** Null when Rock could not be read for it. */
  activityCount: number | null;
  /** YYYY-MM-DD of the last change, or null. */
  updated: string | null;
  canEdit: boolean;
}

export const TEMPLATE_TYPE_SHORT: Record<TemplateType, string> = {
  sunday: 'Sunday',
  youth: 'Youth',
  kids: 'Kids',
  events: 'Events',
  grow: 'Grow',
};

export const TEMPLATE_NAME_REQUIRED = 'Enter a template name.';

/** Rock's ModifiedDateTime is campus wall-clock text; only its date is used. */
export function templateUpdated(modified: string | null | undefined): string | null {
  const date = (modified || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

/** "Sunday · 18 activities · updated 2 Dec · Default for new Sunday services". */
export function templateMeta(t: TemplateView, currentYear?: number): string[] {
  const count = t.activityCount === null ? null : `${t.activityCount} ${t.activityCount === 1 ? 'activity' : 'activities'}`;
  return [
    TEMPLATE_TYPE_SHORT[t.type],
    count,
    t.updated ? `updated ${formatDayMonth(t.updated, currentYear)}` : null,
    t.isDefault ? `Default for new ${TEMPLATE_TYPE_LABELS[t.type]}` : null,
  ].filter((part): part is string => Boolean(part));
}

/** The default checkbox label: "Default for new Sunday services runsheets at Manila". */
export function defaultLabel(type: TemplateType, campus: RunsheetCampusCode): string {
  return `Default for new ${TEMPLATE_TYPE_LABELS[type]} runsheets at ${CAMPUS_NAMES[campus]}`;
}

/** The current default this one would replace, if any. */
export function replacedDefault(
  templates: TemplateView[],
  campus: RunsheetCampusCode,
  type: TemplateType,
  selfId?: number,
): TemplateView | null {
  return templates.find((t) => t.isDefault && t.campus === campus && t.type === type && t.id !== selfId) ?? null;
}

/** What deleting does, said before it happens (SPEC section 6, Templates). */
export function deleteConsequence(t: Pick<TemplateView, 'isDefault' | 'type'>): string {
  const base = 'Services already created from it keep their runsheets.';
  const def = t.isDefault
    ? ` It is the default for new ${TEMPLATE_TYPE_LABELS[t.type]}, so new ones will start from an empty runsheet until you choose another default.`
    : '';
  return `${base}${def} This cannot be undone here.`;
}

export function templateHref(id: number): string {
  return `/services/${id}`;
}
