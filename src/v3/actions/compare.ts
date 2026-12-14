import type { ServicePlan } from '@/lib/v3/plan/types';
import { pairActivities, planFieldValues } from './fieldModel';
import { wordDiff, type DiffPart } from './wordDiff';

export interface FieldDifference {
  key: string;
  label: string;
  /** The compared service's value (shown in red). */
  before: string;
  /** This service's value (shown in green). */
  after: string;
  parts: DiffPart[];
}

export type ActivityDifferenceKind = 'changed' | 'only-here' | 'only-there';

export interface ActivityDifference {
  /** Activity title as it reads in the plan it exists in (this plan when both have it). */
  title: string;
  kind: ActivityDifferenceKind;
  fields: FieldDifference[];
}

export interface PlanComparison {
  differences: ActivityDifference[];
  /** Field differences plus activities that exist on one side only. */
  differenceCount: number;
  /** Activities present on both sides with nothing different. */
  sameCount: number;
}

/**
 * Compares this plan with another service's (SPEC "Compare"): activities are paired by title, then
 * their fields are compared as text. Every difference reads from the other service to this one:
 * red is the other service, green is this plan.
 */
export function comparePlans(here: ServicePlan, there: ServicePlan): PlanComparison {
  const differences: ActivityDifference[] = [];
  let differenceCount = 0;
  let sameCount = 0;

  for (const pair of pairActivities(here.activities, there.activities)) {
    if (!pair.here || !pair.there) {
      const only = (pair.here ?? pair.there)!;
      differences.push({ title: only.titleText || 'Untitled activity', kind: pair.here ? 'only-here' : 'only-there', fields: [] });
      differenceCount += 1;
      continue;
    }
    const mine = new Map(planFieldValues(here, pair.here).map((field) => [field.key, field]));
    const theirs = new Map(planFieldValues(there, pair.there).map((field) => [field.key, field]));
    const fields: FieldDifference[] = [];
    // This plan's fields in its order, then those only the other service has: a column the other
    // service filled in and this plan lacks is a difference too.
    for (const key of new Set([...mine.keys(), ...theirs.keys()])) {
      const field = (mine.get(key) ?? theirs.get(key))!;
      const before = theirs.get(key)?.text ?? '';
      const after = mine.get(key)?.text ?? '';
      if (before === after) continue;
      // Short values (a duration, a name) read best whole; only free text is compared word by word.
      const parts: DiffPart[] =
        field.kind === 'richText'
          ? wordDiff(before, after)
          : [...(before ? [{ kind: 'del' as const, text: before }] : []), ...(after ? [{ kind: 'ins' as const, text: after }] : [])];
      fields.push({ key, label: field.label, before, after, parts });
    }
    if (fields.length === 0) {
      sameCount += 1;
      continue;
    }
    differenceCount += fields.length;
    differences.push({ title: pair.here.titleText || 'Untitled activity', kind: 'changed', fields });
  }
  return { differences, differenceCount, sameCount };
}
