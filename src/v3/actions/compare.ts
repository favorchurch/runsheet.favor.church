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
    const mine = planFieldValues(here, pair.here);
    const theirs = new Map(planFieldValues(there, pair.there).map((field) => [field.key, field]));
    const fields: FieldDifference[] = [];
    for (const field of mine) {
      const other = theirs.get(field.key);
      const before = other?.text ?? '';
      if (before === field.text) continue;
      // Short values (a duration, a name) read best whole; only free text is compared word by word.
      const parts: DiffPart[] =
        field.kind === 'richText'
          ? wordDiff(before, field.text)
          : [...(before ? [{ kind: 'del' as const, text: before }] : []), ...(field.text ? [{ kind: 'ins' as const, text: field.text }] : [])];
      fields.push({ key: field.key, label: field.label, before, after: field.text, parts });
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
