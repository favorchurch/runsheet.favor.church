/**
 * The made-up rows of R1's scenes (docs/v3/255-sections/studio/app/scenes.json), for the render
 * fixtures of the section work (runsheet 255). All names are fictional.
 */
import { FALLBACK_RUNSHEET_COLUMNS } from '@/constants/runsheetColumns';
import { SECTION_FIELD_KEY, sectionToStored, walkRows, type SectionTiming } from '@/lib/v3/plan/sections';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import type { RunsheetDetails } from '@/types/Runsheet';
import { ACT, fixturePlan, type FixturePlanOptions } from '@/v3/workspace/fixtures/data';
import { formatClock, retime } from '@/v3/workspace/model';

/**
 * `before` is a runsheet of today: timed song rows over songs with 0 min, and no headings.
 * `over` and `free` are `sections` with songs that run past or short of Fast Songs' set end.
 */
export type SectionScene = 'before' | 'sections' | 'over' | 'free';

export const SECTION_ROW = {
  preService: 301,
  fastSongs: ACT.fastSongs,
  welcome: 303,
  slowSongs: ACT.slowSongs,
  message: 305,
  angelsMedley: 201,
  theJoy: 202,
  steadfast: 203,
  evenHere: 204,
} as const;

/** Fast Songs ends 9:15 AM on a runsheet that starts at 8:00 AM. */
export const FAST_SONGS_END: SectionTiming = { kind: 'end', minutes: 75 };
export const SLOW_SONGS_LENGTH: SectionTiming = { kind: 'length', minutes: 20 };

const NO_TIME: SectionTiming = { kind: 'none' };

/** The Sunday fixture's rows as one scene has them. `welcome: false` leaves out that heading. */
export function sceneActivities(
  base: readonly PlanActivity[],
  scene: SectionScene,
  startMinutes: number,
  { welcome = true }: { welcome?: boolean } = {},
): PlanActivity[] {
  const like = base[0];
  const before = scene === 'before';
  const row = (id: number, title: string, minutes: number, band = '', screens = ''): PlanActivity => ({
    ...like,
    id,
    title,
    titleText: title,
    durationMinutes: minutes,
    detail: '',
    songItemId: null,
    fields: {},
    people: like.people.map((cell) => ({ ...cell, names: [] })),
    teamNotes: like.teamNotes.map((note) => ({
      ...note,
      value: note.key === 'MAININSTRUMENT' ? band : note.key === 'LED WALL' ? screens : '',
    })),
  });
  const song = (id: number, title: string, minutes: number, band: string) => row(id, title, before ? 0 : minutes, band, 'Lyrics');
  const heading = (id: number, title: string) => (before ? [] : [{ ...row(id, title, 0), section: NO_TIME }]);
  const headed = (activity: PlanActivity, section: SectionTiming) => (before ? activity : { ...activity, durationMinutes: 0, section });

  const rows: PlanActivity[] = [...heading(SECTION_ROW.preService, 'Pre-service')];
  for (const activity of base) {
    if (activity.id === ACT.mc1 && welcome) rows.push(...heading(SECTION_ROW.welcome, 'Welcome'));
    if (activity.id === ACT.mc2) rows.push(...heading(SECTION_ROW.message, 'Message'));
    if (activity.id === ACT.fastSongs) {
      rows.push(
        headed(activity, FAST_SONGS_END),
        song(SECTION_ROW.angelsMedley, 'Angels Medley', scene === 'over' ? 8 : scene === 'free' ? 3 : 5, 'Electric lead, full band'),
        song(SECTION_ROW.theJoy, 'The Joy', 10, 'Full band'),
      );
    } else if (activity.id === ACT.slowSongs) {
      rows.push(
        headed(activity, SLOW_SONGS_LENGTH),
        song(SECTION_ROW.steadfast, 'Steadfast', 10, 'Keys lead'),
        song(SECTION_ROW.evenHere, 'Even Here', 10, 'Acoustic guitar'),
      );
    } else rows.push(activity);
  }
  return retime(rows.map((activity, order) => ({ ...activity, order })), startMinutes);
}

/** The fixture plan of one scene, with the SECTION field present in Rock. */
export function sectionPlan(scene: SectionScene, options: FixturePlanOptions): ServicePlan {
  const base = fixturePlan(options);
  const activities = sceneActivities(base.activities, scene, base.serviceStartMinutes);
  return {
    ...base,
    sectionsEnabled: true,
    activities,
    plannedEndMinutes: walkRows(activities, base.serviceStartMinutes).plannedEndMinutes,
  };
}

/** The same scene as the loaders return it, for the Classic table and the PDF. */
export function sectionDetails(scene: SectionScene, startMinutes = 8 * 60): RunsheetDetails {
  const plan = sectionPlan(scene, { canEdit: true, startMinutes });
  return {
    channelId: plan.channelId,
    name: 'MNL Sunday Service // December 13, 2026 // 9AM',
    subtitle: plan.subtitle,
    startTime: formatClock(startMinutes),
    contentChannelTypeId: 13,
    sectionsEnabled: true,
    columns: FALLBACK_RUNSHEET_COLUMNS,
    items: plan.activities.map((activity, index) => {
      const attributeValues: Record<string, string> = {
        ACTIVITYTITLE: activity.title,
        PLATFORM: activity.people.flatMap((cell) => cell.names).join(', '),
        DESCRIPTION: activity.detail,
        ...Object.fromEntries(activity.teamNotes.map((note) => [note.key, note.value])),
        ...(activity.section ? { [SECTION_FIELD_KEY]: sectionToStored(activity.section) } : {}),
      };
      return {
        id: activity.id,
        title: activity.title,
        order: index + 1,
        duration: activity.durationMinutes,
        songItemId: activity.songItemId,
        detail: activity.detail,
        attributeValues,
      };
    }),
  };
}
