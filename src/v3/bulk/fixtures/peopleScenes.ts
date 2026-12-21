import type { PlanActivity } from '@/lib/v3/plan/types';

/** The five People scenes (P1 to P5): the picker open on the first activity's People cell. */
export const PEOPLE_SCENES = ['people-editor', 'people-loading', 'people-no-results', 'people-error', 'people-offline'] as const;
export type PeopleScene = (typeof PEOPLE_SCENES)[number];

/** The first activity (Runsheet Huddle) names Mara Santos, and Liza Ramos as a guest, as the plan holds them. */
const PEOPLE_FIRST_ROW = 'Mara Santos, Liza Ramos (guest)';
export function seedPeople(rows: PlanActivity[]): PlanActivity[] {
  const [first, ...rest] = rows;
  const cell = first?.people[0];
  if (!first || !cell) return rows;
  return [{ ...first, people: [{ ...cell, names: ['Mara Santos', 'Liza Ramos'] }, ...first.people.slice(1)], fields: { ...first.fields, [cell.key]: PEOPLE_FIRST_ROW } }, ...rest];
}
