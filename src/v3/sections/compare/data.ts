import { walkRows, type SectionTiming } from '@/lib/v3/plan/sections';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { SERVICES, SOURCE_ID, fixtureServiceApi, laterPlan, sourcePlan } from '@/v3/actions/fixtures/data';
import type { ServiceActionsApi } from '@/v3/actions/types';
import { SECTION_ROW, sceneActivities, type SectionScene } from '@/v3/sections/fixtures/rows';
import { retime } from '@/v3/workspace/model';

/**
 * Made-up services with section headings for Compare (runsheet 255). The 11AM service starts two hours
 * after the 9AM one, so its "Ends at" reads a different clock time and is still the same set time. Its
 * Slow Songs is 25 minutes, the one set time that differs. 4PM has no Welcome heading, and last week's
 * service has no headings at all.
 */

interface Variant {
  start: number;
  scene?: SectionScene;
  welcome?: boolean;
  slowSongs?: SectionTiming;
}

export const COMPARE_VARIANTS: Record<number, Variant> = {
  [SOURCE_ID]: { start: 8 * 60 },
  2292: { start: 10 * 60, slowSongs: { kind: 'length', minutes: 25 } },
  2293: { start: 15 * 60, welcome: false },
  2290: { start: 8 * 60, scene: 'before' },
};

export function sectionsComparePlan(channelId: number): ServicePlan {
  const service = SERVICES.find((s) => s.channelId === channelId);
  const variant = COMPARE_VARIANTS[channelId];
  if (!service || !variant) throw new Error('no made-up service ' + channelId);
  const base = channelId === SOURCE_ID ? sourcePlan() : laterPlan(channelId, service.name);
  const { start, scene = 'sections', welcome, slowSongs } = variant;
  let activities = sceneActivities(base.activities, scene, start, { welcome });
  if (slowSongs) activities = retime(activities.map((a) => (a.id === SECTION_ROW.slowSongs ? { ...a, section: slowSongs } : a)), start);
  return { ...base, sectionsEnabled: true, serviceStartMinutes: start, activities, plannedEndMinutes: walkRows(activities, start).plannedEndMinutes };
}

/**
 * The 11AM service of the `differs` screen: the 9AM activities exactly, so only headings differ. It has no
 * Pre-service heading, Fast Songs has no set time, Slow Songs is 25 minutes and Welcome runs after MC1.
 */
export function headingsDifferPlan(): ServicePlan {
  const nine = sectionsComparePlan(SOURCE_ID);
  const start = COMPARE_VARIANTS[2292].start;
  const changes: Partial<Record<number, SectionTiming>> = {
    [SECTION_ROW.fastSongs]: { kind: 'none' },
    [SECTION_ROW.slowSongs]: { kind: 'length', minutes: 25 },
  };
  const rows = nine.activities.filter((a) => a.id !== SECTION_ROW.preService).map((a) => (changes[a.id] ? { ...a, section: changes[a.id] } : a));
  const welcome = rows.findIndex((a) => a.id === SECTION_ROW.welcome);
  [rows[welcome], rows[welcome + 1]] = [rows[welcome + 1], rows[welcome]];
  const activities = retime(rows, start);
  const name = SERVICES.find((s) => s.channelId === 2292)!.name;
  return { ...nine, channelId: 2292, name, serviceStartMinutes: start, activities, plannedEndMinutes: walkRows(activities, start).plannedEndMinutes };
}

export function sectionsCompareApi(planFor: (channelId: number) => ServicePlan = sectionsComparePlan): ServiceActionsApi {
  return {
    ...fixtureServiceApi(),
    loadPlan: async (channelId) =>
      COMPARE_VARIANTS[channelId] ? { success: true, plan: planFor(channelId) } : { success: false, error: 'Not found', notFound: true },
  };
}
