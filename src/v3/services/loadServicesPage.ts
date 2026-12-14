import 'server-only';

import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { listServices } from '@/server-actions/v3/services/listServices';
import { getServicePlanningOptions } from '@/server-actions/v3/services/planningOptions';
import { listTemplates } from '@/server-actions/v3/templates/templateActions';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import type { AuthUser } from '@/types/AuthUser';
import { templateUpdated, type TemplateView } from '@/v3/templates/model';
import { formatShortDate, serviceRowTitle } from './model';
import type { ServiceSource, ServicesPageData } from './types';

/** Activity counts are read for this many templates at most. */
const COUNT_LIMIT = 24;
/** Services offered as "Copy of" sources in New template. */
const SOURCE_LIMIT = 20;

async function activityCount(id: number): Promise<number | null> {
  try {
    const details = await rockGetRunsheetDetails(id);
    return details.success && details.data ? details.data.items.filter((item) => !item.isDeleted).length : null;
  } catch {
    return null;
  }
}

/**
 * Everything the Services screen shows, read per request with the signed-in person's own access:
 * the list (archived included for planners; the screen hides it until asked), what New service
 * may offer, and the templates with their activity counts.
 */
export const PLANNING_ERROR = 'Planning options could not be loaded from Rock. Reload to try again.';

export async function loadServicesPage(user: AuthUser): Promise<ServicesPageData> {
  const [list, planning] = await Promise.all([
    listServices({ archived: true }),
    getServicePlanningOptions().catch(() => ({ campuses: [], failed: true as const })),
  ]);
  const home = runsheetHomeCampus(user);

  if (!list.ok) {
    return {
      error: list.error,
      groups: [],
      campuses: [],
      initialCampus: home,
      canPlan: false,
      planning: [],
      templates: [],
      serviceSources: [],
    };
  }

  let templates: TemplateView[] = [];
  let templatesError: string | undefined;
  if (list.canPlan) {
    const result = await listTemplates();
    if (result.success) {
      const defaults = new Set(result.defaults.map((d) => d.templateId));
      const counts = await Promise.all(
        result.templates.map((t, i) => (i < COUNT_LIMIT ? activityCount(t.id) : Promise.resolve(null))),
      );
      templates = result.templates.map((t, i) => ({
        id: t.id,
        name: t.name,
        campus: t.campus,
        type: t.type,
        isDefault: defaults.has(t.id),
        activityCount: counts[i],
        updated: templateUpdated(t.modifiedDateTime),
        canEdit: t.canEdit,
      }));
    } else {
      templatesError = 'Templates could not be loaded from Rock. Reload to try again.';
    }
  }

  const serviceSources: ServiceSource[] = list.groups
    .filter((group) => group.key !== 'archived')
    .flatMap((group) => group.services)
    .filter((row) => row.canEdit && row.campus)
    .slice(0, SOURCE_LIMIT)
    .map((row) => ({
      id: row.id,
      campus: row.campus!,
      label: row.date ? `${serviceRowTitle(row)}, ${formatShortDate(row.date)}` : serviceRowTitle(row),
    }));

  const campuses = list.campuses;
  return {
    groups: list.groups,
    campuses,
    initialCampus: home && campuses.includes(home) ? home : (campuses[0] ?? null),
    canPlan: list.canPlan,
    planning: planning.campuses,
    ...(list.canPlan && 'failed' in planning ? { planningError: PLANNING_ERROR } : {}),
    templates,
    templatesError,
    serviceSources,
  };
}
