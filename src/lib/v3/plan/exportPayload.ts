import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { isRestrictedColumn } from './planModel';
import type { ServicePlan, ServicePlanExport } from './types';

/**
 * The plan as it may leave the app (PDF, share, download). Built field by field so restricted
 * preacher notes, and anything added to the plan later, are never exported by accident.
 */
export function toServicePlanExport(plan: ServicePlan): ServicePlanExport {
  return {
    channelId: plan.channelId,
    name: plan.name,
    subtitle: plan.subtitle,
    serviceStart: plan.serviceStart,
    serviceStartMinutes: plan.serviceStartMinutes,
    plannedEndMinutes: plan.plannedEndMinutes,
    columns: plan.columns.filter((col) => !isRestrictedColumn(col)).map((col) => ({ ...col })),
    activities: plan.activities.map(({ siblingKey: _siblingKey, unpickedMusic: _unpickedMusic, ...activity }) => ({
      ...activity,
      people: activity.people.filter((cell) => !isRestrictedColumn({ key: cell.key, name: cell.label })).map((cell) => ({ ...cell, names: [...cell.names] })),
      teamNotes: activity.teamNotes.filter((note) => !isRestrictedColumn({ key: note.key, name: note.label })).map((note) => ({ ...note })),
      fields: Object.fromEntries(Object.entries(activity.fields).filter(([key]) => !isRestrictedPreacherNoteField(key))),
    })),
    // Rock links are for people working in the app, not for shares or PDFs.
    keyRoles: plan.keyRoles.map(({ role, state, value }) => ({ role, state, value })),
    loadedAt: plan.loadedAt,
  };
}
