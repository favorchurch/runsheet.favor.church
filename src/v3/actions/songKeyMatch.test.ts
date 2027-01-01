import type { ServicePlan } from '@/lib/v3/plan/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { pairActivities } from './fieldModel';
import { planCopyRows } from './copyRows';

const plan = fixturePlan({ canEdit: true });
const make = (id: number, titleText: string) => ({ ...plan.activities[0], id, titleText, title: `<p>${titleText}</p>`, fields: { ACTIVITYTITLE: `<p>${titleText}</p>` } });

test('pairing and copying find a unique keyless title after exact matches', () => {
  const source = make(1, "I've Got Joy");
  const target = make(2, "I've Got Joy (Bb-B)");
  expect(pairActivities([source], [target])[0].there?.id).toBe(2);
  expect(planCopyRows({ ...plan, activities: [source] }, { ...plan, activities: [target] }, [1], false)[0].targetId).toBe(2);
  expect(pairActivities([source, make(3, "I've Got Joy (C)")], [target]).filter((p) => p.there && p.here)).toHaveLength(0);
});

test('headings only match headings', () => {
  expect(pairActivities([{ ...make(1, 'Song'), section: {} as NonNullable<typeof plan.activities[0]['section']> }], [make(2, 'Song (C)')])[0].there).toBeNull();
});

test('copy duration uses the exact target title for identity and leaves its title alone', () => {
  const source = { ...make(1, "I've Got Joy"), durationMinutes: 7 };
  const target = { ...make(2, "I've Got Joy (Bb-B)"), durationMinutes: 3 };
  const copy = planCopyRows({ ...plan, activities: [source] }, { ...plan, activities: [target] }, [1], false)[0];
  expect(copy.targetId).toBe(2);
  expect(copy.identity.title).toBe("i've got joy (bb-b)");
  expect(copy.updates.map((cell) => cell.field.key)).toContain('DURATION');
  expect(copy.updates.map((cell) => cell.field.key)).not.toContain('ACTIVITYTITLE');
});

test('a source with lineage can match an unlinked keyed target', () => {
  const source = make(1, "I've Got Joy");
  const target = make(2, "I've Got Joy (Bb-B)");
  const copy = planCopyRows({ ...plan, activities: [source] }, { ...plan, activities: [target] }, [1], false, true, { source: { 1: 'orphan' } })[0];
  expect(copy.targetId).toBe(2);
  expect(copy.kind).not.toBe('conflict');
});

test('keyless fallback rejects two keyed titles and duplicates including exact pairs', () => {
  for (const [left, right] of [
    [[make(1, 'Prayer (A)')], [make(2, 'Prayer (B)')]],
    [[make(1, 'Song'), make(3, 'Song (C)')], [make(2, 'Song (C)'), make(4, 'Song (D)')]],
  ]) {
    const pairs = pairActivities(left, right);
    const copies = planCopyRows({ ...plan, activities: left }, { ...plan, activities: right }, [1], false);
    expect(pairs.find((p) => p.here?.id === 1)?.there).toBeNull();
    expect(copies[0].targetId).toBeUndefined();
  }
});

test('pairing and copying tolerate trailing whitespace after a title key', () => {
  const source = make(1, 'Song');
  const target = make(2, 'Song (C) ');
  expect(pairActivities([source], [target])[0].there?.id).toBe(2);
  expect(planCopyRows({ ...plan, activities: [source] }, { ...plan, activities: [target] }, [1], false)[0].targetId).toBe(2);
});

test('a stored key never replaces another key typed in the target title without a tick', () => {
  const on: ServicePlan = { ...plan, songKeysEnabled: true };
  const source = { ...make(1, 'Song'), songItemId: 7, songKeys: 'B', fields: { ...make(1, 'Song').fields, SONGITEMID: '7', SONGKEYS: 'B' } };
  const keyCell = (titleText: string) => {
    const target = { ...make(2, titleText), songItemId: 7, songKeys: '', fields: { ...make(2, titleText).fields, SONGITEMID: '7', SONGKEYS: '' } };
    return planCopyRows({ ...on, activities: [source] }, { ...on, activities: [target] }, [1], false)[0].updates.find((cell) => cell.field.key === 'SONGKEYS');
  };
  expect(keyCell('Song (A)')).toMatchObject({ conflict: true, base: { raw: '', text: 'A' } });
  expect(keyCell('Song (B)')).toBeUndefined();
  expect(keyCell('Song')).toMatchObject({ conflict: false });
});
