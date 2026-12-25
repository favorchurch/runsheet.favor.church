import { describe, expect, it } from '@jest/globals';
import { APPLY_DELETE_FIELD_KEY, APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { groupVersions, planRestore, valuesAtVersion } from '../model';

const plan = fixturePlan({ canEdit: true });
const GONE = 9001;

let id = 0;
function entry(revision: number, over: Partial<V3ChangeLogEntry>): V3ChangeLogEntry {
  id += 1;
  return {
    id,
    channelId: plan.channelId,
    revision,
    entryIndex: 0,
    actorPersonId: 5,
    actorDisplayName: 'Paolo Reyes',
    changedAt: '2026-12-12T23:00:00.000Z',
    itemId: ACT.sermon,
    fieldKey: 'DURATION',
    beforeValue: null,
    afterValue: null,
    summary: 'Changed',
    ...over,
  };
}
const point = (revision: number) => entry(revision, { itemId: null, fieldKey: APPLY_POINT_FIELD_KEY, summary: 'Before changes from 9AM' });
const change = (revision: number, itemId: number, beforeValue: string, afterValue: string) => entry(revision, { itemId, beforeValue, afterValue });
const deleted = (revision: number, itemId: number) => entry(revision, { itemId, fieldKey: 'activity', beforeValue: 'Offering', afterValue: null });
const restored = (revision: number, itemId: number) => entry(revision, { itemId, fieldKey: 'activity', beforeValue: null, afterValue: 'Offering' });
const sermonBack = { channelId: plan.channelId, itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '42' };

describe('planRestore with apply-points', () => {
  it('does not count an apply-point as something it skips', () => {
    expect(planRestore([point(2), change(3, ACT.sermon, '42', '45')], 1, plan)).toEqual({ writes: [sermonBack], skipped: 0 });
  });

  it('counts none of several apply-points', () => {
    expect(planRestore([point(2), point(3), point(4)], 1, plan)).toEqual({ writes: [], skipped: 0 });
  });

  it('neither writes nor skips the changes of an activity that comes back whole', () => {
    const log = [point(2), change(3, GONE, '4', '9'), deleted(4, GONE), change(5, ACT.sermon, '42', '45')];
    expect(planRestore(log, 1, plan, { comingBack: [GONE], back: {} })).toEqual({ writes: [sermonBack], skipped: 0 });
  });

  it('still counts a move of an activity that comes back, and another deleted activity', () => {
    const moved = entry(3, { itemId: GONE, fieldKey: 'order', afterValue: 'up' });
    expect(planRestore([point(2), moved, deleted(4, GONE), deleted(5, 9002)], 1, plan, { comingBack: [GONE], back: {} }).skipped).toBe(2);
  });

  it('puts the old values of a replaced activity on the one that replaced it', () => {
    const log = [change(2, GONE, '42', '50'), point(3), deleted(4, GONE), restored(5, ACT.sermon)];
    const reloaded = {
      ...plan,
      activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, fields: { ...a.fields, DURATION: '45' } } : a)),
    };
    expect(planRestore(log, 1, reloaded, { comingBack: [], back: { [GONE]: ACT.sermon } })).toEqual({ writes: [sermonBack], skipped: 0 });
  });

  it('leaves a duration that was blank filled, and still writes the rest', () => {
    const log = [point(2), change(3, ACT.sermon, '', '45'), entry(4, { itemId: ACT.sermon, fieldKey: 'ACTIVITYTITLE', beforeValue: 'Word', afterValue: 'Sermon' })];
    const planned = planRestore(log, 1, plan);
    expect(planned.writes.map((w) => [w.field, w.value])).toEqual([['ACTIVITYTITLE', 'Word']]);
    expect(planned).toMatchObject({ skipped: 0, blankKept: 1 });
  });

  it('lists the apply-point by the line the apply recorded', () => {
    expect(groupVersions([point(1)])[0].summary).toBe('Before changes from 9AM.');
  });
});

describe('the link an apply logs with a delete', () => {
  const summary = 'Deleted activity "Offering"';
  const removal = { ...deleted(3, GONE), summary };
  const link = entry(3, { entryIndex: 1, itemId: GONE, fieldKey: APPLY_DELETE_FIELD_KEY, afterValue: '2', summary });

  it('is not a value at a version', () => {
    expect([...valuesAtVersion([point(2), removal, link], 1).keys()]).toEqual([]);
  });

  it('is not skipped or written by a restore that brings the activity back', () => {
    expect(planRestore([point(2), removal, link], 1, plan, { comingBack: [GONE], back: {} })).toEqual({ writes: [], skipped: 0 });
  });

  it('adds no second sentence to the version of the delete', () => {
    expect(groupVersions([removal, link])[0].summary).toBe('Deleted activity "Offering"');
  });
});

describe('the origin an apply-point records for a restored copy', () => {
  const marker = point(2);
  const origin = entry(2, { entryIndex: 1, itemId: GONE, fieldKey: APPLY_DELETE_FIELD_KEY, beforeValue: '103', summary: marker.summary });

  it('is not a value at a version', () => {
    expect([...valuesAtVersion([marker, origin], 1).keys()]).toEqual([]);
  });

  it('is not skipped or written by a restore', () => {
    expect(planRestore([marker, origin], 1, plan)).toEqual({ writes: [], skipped: 0 });
  });

  it('adds no second line or sentence to the version list', () => {
    expect(groupVersions([marker, origin]).map((v) => v.summary)).toEqual(['Before changes from 9AM.']);
  });
});

describe('a restored copy that a later apply deleted again', () => {
  const COPY = 9002;
  const origin = entry(6, { entryIndex: 1, itemId: COPY, fieldKey: APPLY_DELETE_FIELD_KEY, beforeValue: String(GONE), summary: 'Before changes from 9AM' });
  const cycle = [point(2), deleted(3, GONE), restored(4, COPY), change(5, COPY, '4', '9'), point(6), origin, deleted(7, COPY)];

  it('is not counted as skipped when the activity it stood for comes back', () => {
    expect(planRestore(cycle, 2, plan, { comingBack: [GONE], back: {} })).toEqual({ writes: [], skipped: 0 });
  });

  it('is not counted as skipped once another copy stands in, and its old value goes there', () => {
    const log = [...cycle, restored(8, ACT.sermon)];
    const reloaded = {
      ...plan,
      activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, fields: { ...a.fields, DURATION: '45' } } : a)),
    };
    expect(planRestore(log, 2, reloaded, { comingBack: [], back: { [GONE]: ACT.sermon, [COPY]: ACT.sermon } })).toEqual({
      writes: [{ channelId: plan.channelId, itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '4' }],
      skipped: 0,
    });
  });

  it('is followed through a second cycle, whichever order the records are read in', () => {
    const SECOND = 9003;
    const next = entry(10, { entryIndex: 1, itemId: SECOND, fieldKey: APPLY_DELETE_FIELD_KEY, beforeValue: String(COPY), summary: 'Before changes from 9AM' });
    const log = [next, deleted(11, SECOND), restored(9, SECOND), point(10), ...cycle];
    expect(planRestore(log, 2, plan, { comingBack: [GONE], back: {} })).toEqual({ writes: [], skipped: 0 });
  });

  it('is still counted when no apply recorded where it came from', () => {
    const byHand = cycle.filter((e) => e !== origin);
    expect(planRestore(byHand, 2, plan, { comingBack: [GONE], back: {} }).skipped).toBe(3);
  });
});
