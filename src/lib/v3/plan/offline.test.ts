import { describe, expect, it } from '@jest/globals';
import { coalesceFieldEdits } from './offline';
import type { OfflineOp } from './types';

const save = (opId: string, itemId: number | string, field: string, baseValue: string | null, value: string): OfflineOp => ({
  opId, kind: 'saveField', itemId, field, baseValue, value,
});

describe('coalesceFieldEdits', () => {
  it('folds a chain of edits to one field into one save from first base to last value', () => {
    const steps = coalesceFieldEdits([save('a', 1, 'AUDIO', 'x', 'y'), save('b', 1, 'AUDIO', 'y', 'z'), save('c', 1, 'AUDIO', 'z', 'w')]);
    expect(steps).toEqual([{ op: save('a', 1, 'AUDIO', 'x', 'w'), opIds: ['a', 'b', 'c'] }]);
  });

  it('treats field aliases as the same field', () => {
    const steps = coalesceFieldEdits([save('a', 1, 'title', 'x', 'y'), save('b', 1, 'ACTIVITYTITLE', 'y', 'z')]);
    expect(steps).toHaveLength(1);
    expect(steps[0].opIds).toEqual(['a', 'b']);
  });

  it.each([
    ['a base that does not continue the chain', [save('a', 1, 'AUDIO', 'x', 'y'), save('b', 1, 'AUDIO', 'other', 'z')]],
    ['a different field', [save('a', 1, 'AUDIO', 'x', 'y'), save('b', 1, 'LIGHTING', 'y', 'z')]],
    ['a different item', [save('a', 1, 'AUDIO', 'x', 'y'), save('b', 2, 'AUDIO', 'y', 'z')]],
    ['a numeric id and a client id that look alike', [save('a', 1, 'AUDIO', 'x', 'y'), save('b', '1', 'AUDIO', 'y', 'z')]],
  ])('keeps separate steps for %s', (_label, ops) => {
    expect(coalesceFieldEdits(ops)).toHaveLength(2);
  });

  it('ends chains at a structural op', () => {
    const steps = coalesceFieldEdits([
      save('a', 1, 'AUDIO', 'x', 'y'),
      { opId: 'm', kind: 'move', itemId: 1, direction: 'up' },
      save('b', 1, 'AUDIO', 'y', 'z'),
    ]);
    expect(steps.map((s) => s.opIds)).toEqual([['a'], ['m'], ['b']]);
  });
});
