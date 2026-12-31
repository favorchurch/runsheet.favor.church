/** The shared made-up rows of R1's scenes (runsheet 255) keep the clock times the design shows. */
import { describe, expect, it } from '@jest/globals';
import { sectionState } from '@/lib/v3/plan/sections';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { SECTION_ROW, sectionDetails, sectionPlan, type SectionScene } from '@/v3/sections/fixtures/rows';
import { formatClock } from '@/v3/workspace/model';

const shown = (scene: SectionScene) => {
  const { activities } = sectionPlan(scene, { canEdit: true });
  const at = (title: string) => formatClock(activities.find((a) => a.titleText === title)!.plannedStartMinutes);
  const fast = sectionState(activities, activities.findIndex((a) => a.id === SECTION_ROW.fastSongs));
  return { mc1: at('MC1'), mc2: at('MC2'), over: fast?.overMinutes, free: fast?.freeMinutes };
};

describe('the scene rows', () => {
  it('ends Fast Songs at 9:15 AM whether the songs fit, run over or run short', () => {
    expect(shown('sections')).toEqual({ mc1: '9:15 AM', mc2: '9:38 AM', over: 0, free: 0 });
    expect(shown('over')).toEqual({ mc1: '9:15 AM', mc2: '9:38 AM', over: 3, free: 0 });
    expect(shown('free')).toEqual({ mc1: '9:15 AM', mc2: '9:38 AM', over: 0, free: 2 });
  });

  it('has no heading in the runsheet of today', () => {
    expect(sectionPlan('before', { canEdit: true }).activities.filter((a) => a.section)).toEqual([]);
  });

  it('gives Classic and the PDF the same times as the plan', () => {
    for (const scene of ['before', 'sections', 'over', 'free'] as const) {
      const times = (plan: { activities: Array<{ id: number; plannedStartMinutes: number }> }) =>
        plan.activities.map((a) => [a.id, a.plannedStartMinutes]);
      const built = buildServicePlan({ details: sectionDetails(scene), canEdit: true, roster: null });
      expect(times(built)).toEqual(times(sectionPlan(scene, { canEdit: true })));
    }
  });
});
