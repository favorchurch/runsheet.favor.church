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
    columns: plan.columns.map((col) => ({ ...col })),
    activities: plan.activities.map((activity) => ({
      ...activity,
      people: activity.people.map((cell) => ({ ...cell, names: [...cell.names] })),
      teamNotes: activity.teamNotes.map((note) => ({ ...note })),
      fields: { ...activity.fields },
    })),
    keyRoles: plan.keyRoles.map((role) => ({ ...role })),
    loadedAt: plan.loadedAt,
  };
}
