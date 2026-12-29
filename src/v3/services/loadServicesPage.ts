import 'server-only';

import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { SECTION_FIELD_KEY, parseSection } from '@/lib/v3/plan/sections';
import { listServices } from '@/server-actions/v3/services/listServices';
import { getServicePlanningOptions } from '@/server-actions/v3/services/planningOptions';
import { listTemplates } from '@/server-actions/v3/templates/templateActions';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import type { AuthUser } from '@/types/AuthUser';
import { templateUpdated, type TemplateView } from '@/v3/templates/model';
import { formatShortDate, serviceRowTitle } from './model';
import type { ServiceSource, ServicesListData, ServicesPageData, ServicesTemplates } from './types';

/** Activity counts are read for every template, this many Rock reads at a time. */
export const COUNT_CONCURRENCY = 6;
/** Services offered as "Copy of" sources in New template. */
const SOURCE_LIMIT = 20;

/** Maps every item with at most `limit` calls in flight, keeping the input order. */
async function mapBounded<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function activityCount(id: number): Promise<number | null> {
  try {
    const details = await rockGetRunsheetDetails(id);
    if (!details.success || !details.data) return null;
    return details.data.items.filter((item) => !item.isDeleted && !parseSection(item.attributeValues?.[SECTION_FIELD_KEY])).length;
  } catch {
    return null;
  }
}

export const PLANNING_ERROR = 'Planning options could not be loaded from Rock. Reload to try again.';

/**
 * The list half of the Services screen, read per request with the signed-in person's own access:
 * the list (archived included for planners; the screen hides it until asked), what New service may
 * offer, and the services a new template may copy. The templates come from loadServicesTemplates.
 */
export async function loadServicesList(user: AuthUser, requestedCampus?: string | string[]): Promise<ServicesListData> {
  const [list, planning] = await Promise.all([
    listServices({ archived: true, awaiting: 'all' }),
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
      serviceSources: [],
    };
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
    awaiting: list.awaiting ?? [],
    campuses,
    initialCampus: typeof requestedCampus === 'string' && campuses.includes(requestedCampus as typeof campuses[number])
      ? requestedCampus as typeof campuses[number]
      : home && campuses.includes(home) ? home : (campuses[0] ?? null),
    canPlan: list.canPlan,
    planning: planning.campuses,
    ...(list.canPlan && 'failed' in planning ? { planningError: PLANNING_ERROR } : {}),
    serviceSources,
  };
}

/**
 * The templates with their activity counts, for planners. The slow half of the screen (one Rock
 * read per template), so the page streams it apart from the list.
 */
export async function loadServicesTemplates(): Promise<ServicesTemplates> {
  const result = await listTemplates();
  if (!result.success) return { templates: [], templatesError: 'Templates could not be loaded from Rock. Reload to try again.' };
  const defaults = new Set(result.defaults.map((d) => d.templateId));
  const counts = await mapBounded(result.templates, COUNT_CONCURRENCY, (t) => activityCount(t.id));
  const templates: TemplateView[] = result.templates.map((t, i) => ({
    id: t.id,
    name: t.name,
    campus: t.campus,
    type: t.type,
    isDefault: defaults.has(t.id),
    activityCount: counts[i],
    updated: templateUpdated(t.modifiedDateTime),
    canEdit: t.canEdit,
  }));
  return { templates };
}

/** Everything the Services screen shows, all read before it returns. */
export async function loadServicesPage(user: AuthUser): Promise<ServicesPageData> {
  const list = await loadServicesList(user);
  const templates: ServicesTemplates = list.canPlan && !list.error ? await loadServicesTemplates() : { templates: [] };
  return { ...list, ...templates };
}
