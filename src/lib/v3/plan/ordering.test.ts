import { describe, expect, it } from '@jest/globals';
import { planInsertAt, planMove, sortRows, type OrderUpdate } from './ordering';

const rows = [
  { id: 3, order: 3 },
  { id: 1, order: 1 },
  { id: 2, order: 2 },
];

describe('sortRows', () => {
  it('sorts by order, then id', () => {
    expect(sortRows([{ id: 5, order: 1 }, { id: 4, order: 1 }, { id: 1, order: 0 }]).map((r) => r.id)).toEqual([1, 4, 5]);
  });
});

describe('planInsertAt', () => {
  it.each([
    ['at the top', 0, 0, []],
    ['after the first', 1, 2, [{ id: 2, order: 3 }, { id: 3, order: 4 }]],
    ['at the end', 3, 4, []],
    ['past the end clamps', 10, 4, []],
  ])('%s', (_label, index, order, updates) => {
    expect(planInsertAt(rows, index)).toEqual({ order, updates });
  });

  it('only moves rows that would collide', () => {
    expect(planInsertAt([{ id: 1, order: 0 }, { id: 2, order: 10 }], 1)).toEqual({ order: 1, updates: [] });
  });

  it('inserts into an empty runsheet', () => {
    expect(planInsertAt([], 0)).toEqual({ order: 0, updates: [] });
  });

  it('makes room at the top when the first order is zero', () => {
    expect(planInsertAt([{ id: 1, order: 0 }, { id: 2, order: 1 }], 0)).toEqual({
      order: 0,
      updates: [{ id: 1, order: 1 }, { id: 2, order: 2 }],
    });
  });
});

describe('planMove', () => {
  it.each([
    ['up', 2, 'up', [{ id: 2, order: 1 }, { id: 1, order: 2 }]],
    ['down', 2, 'down', [{ id: 3, order: 2 }, { id: 2, order: 3 }]],
    ['top edge', 1, 'up', null],
    ['bottom edge', 3, 'down', null],
    ['missing row', 9, 'up', null],
  ] as Array<[string, number, 'up' | 'down', OrderUpdate[] | null]>)('%s', (_label, id, direction, expected) => {
    expect(planMove(rows, id, direction)).toEqual(expected);
  });

  it('skips rows that cannot be moved past', () => {
    expect(planMove(rows, 3, 'up', (row) => row.id !== 2)).toEqual([{ id: 3, order: 1 }, { id: 1, order: 3 }]);
  });

  it('goes past several rows, leaving the hidden one between them where it is', () => {
    const four = [1, 2, 3, 4].map((id) => ({ id, order: id }));
    expect(planMove(four, 4, 'up', (row) => row.id !== 2, 2)).toEqual([{ id: 4, order: 1 }, { id: 1, order: 3 }, { id: 3, order: 4 }]);
    expect(planMove(four, 4, 'up', (row) => row.id !== 2, 3)).toBeNull();
  });

  it('separates rows that share an order', () => {
    const updates = planMove([{ id: 1, order: 1 }, { id: 2, order: 1 }], 2, 'up');
    expect(updates).toEqual([{ id: 1, order: 2 }]);
  });
});
