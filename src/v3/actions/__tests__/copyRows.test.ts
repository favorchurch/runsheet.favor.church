import { ACT } from '@/v3/workspace/fixtures/data';
import { planCopyRows, selectedCopyUpdates } from '../copyRows';
import { laterPlan, SERVICES, sourcePlan } from '../fixtures/data';

const source = sourcePlan();
const target = laterPlan(2292, SERVICES[1].name);

it('copies an unchanged missing row, skipping unselected rows and people by default', () => {
  const only = [2];
  const [row] = planCopyRows(source, { ...target, activities: [] }, only, false);
  expect(row).toMatchObject({ sourceId: 2, number: 2, title: 'All-In Huddle', kind: 'add' });
  expect(row.addFields.map(({ key }) => key)).toEqual(['ACTIVITYTITLE', 'DURATION', 'DESCRIPTION', 'AUDIO']);
  expect(planCopyRows(source, { ...target, activities: [] }, only, true)[0].addFields.map(({ key }) => key)).toContain('PLATFORM');
});

it('matches a differently ordered row by normalized title, not by source number or Rock id', () => {
  const activities = [...target.activities].reverse().map((activity) => ({
    ...activity,
    id: activity.id + 100,
    titleText: activity.id === ACT.sermon ? '  SERMON  ' : activity.titleText,
  }));
  const [row] = planCopyRows(source, { ...target, activities }, [ACT.sermon], false);
  expect(row).toMatchObject({ targetId: ACT.sermon + 100, number: 11, kind: 'conflict' });
  expect(row.updates).toEqual([expect.objectContaining({ field: expect.objectContaining({ key: 'DURATION' }), conflict: true })]);
  expect(selectedCopyUpdates(row, new Set())).toEqual([]);
  expect(selectedCopyUpdates(row, new Set([`${ACT.sermon}:DURATION`]))).toHaveLength(1);
});

it('fills an empty slot but never clears destination-only information', () => {
  const activities = target.activities.map((row) => row.id === ACT.sermon ? {
    ...row,
    fields: { ...row.fields, DESCRIPTION: '', MAININSTRUMENT: 'Unique local plan' },
  } : row);
  const [row] = planCopyRows(source, { ...target, activities }, [ACT.sermon], false);
  expect(row.kind).toBe('update');
  expect(selectedCopyUpdates(row, new Set()).map(({ field }) => field.key)).toEqual(['DESCRIPTION']);
  expect(row.updates.map(({ field }) => field.key)).not.toContain('MAININSTRUMENT');
});

it('skips duplicate titles on either side rather than pairing by occurrence', () => {
  const duplicateSource = { ...source, activities: [...source.activities, { ...source.activities[10], id: 999 }] };
  const duplicateTarget = { ...target, activities: [...target.activities, { ...target.activities[10], id: 999 }] };
  for (const [a, b] of [[duplicateSource, target], [source, duplicateTarget]]) {
    expect(planCopyRows(a, b, [ACT.sermon], true)[0]).toMatchObject({ kind: 'conflict', updates: [], addFields: [] });
  }
});

it('excludes hidden/restricted/mismatched fields and marks missing destination fields instead of writing them', () => {
  const [row] = planCopyRows(source, { ...target, columns: [], activities: [] }, [ACT.sermon], false, false);
  expect(row.kind).toBe('add');
  expect(row.addFields.map(({ key }) => key)).toEqual(['ACTIVITYTITLE', 'DURATION']);
  expect(row.notes).toContain("Detail isn't available in this service.");
});

it('uses unique stored lineage for renamed rows without copying the keys', () => {
  const activities = target.activities.map((row) => row.id === ACT.sermon
    ? { ...row, title: 'Message', titleText: 'Message', fields: { ...row.fields, ACTIVITYTITLE: 'Message' } } : row);
  const [row] = planCopyRows(source, { ...target, activities }, [ACT.sermon], false, true, {
    source: { [ACT.sermon]: 'shared' },
    target: { [ACT.sermon]: 'shared' },
  });
  expect(row.targetId).toBe(ACT.sermon);
  expect(row.identity.viaLineage).toBe(true);
  expect(row.updates.map((change) => change.field.key)).toEqual(['ACTIVITYTITLE', 'DURATION']);
  expect(row.updates.every((change) => change.conflict)).toBe(true);
});

it('blocks same-title rows with contradictory existing lineage, or ambiguous duplicate keys', () => {
  for (const keys of [{ [ACT.sermon]: 'other' }, { [ACT.sermon]: 'shared', [ACT.ministry]: 'shared' }]) {
    const [row] = planCopyRows(source, target, [ACT.sermon], false, true, { source: { [ACT.sermon]: 'shared' }, target: keys });
    expect(row).toMatchObject({ kind: 'conflict', updates: [], addFields: [] });
  }
});
