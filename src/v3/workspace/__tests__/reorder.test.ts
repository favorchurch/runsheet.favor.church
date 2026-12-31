import type { PlanActivity } from '@/lib/v3/plan/types';
import { ACT, fixturePlan } from '../fixtures/data';
import {
  EDGE_ZONE,
  LIFT_SCALE_NARROW,
  LIFT_SCALE_WIDE,
  MAX_EDGE_SCROLL,
  edgeScroll,
  liftScale,
  movedMessage,
  movesBetween,
  moveTo,
  orderKey,
  overCancelZone,
  previewMove,
  slotIndex,
  slotShift,
  stepsBetween,
  timeChanges,
  undoneMessage,
} from '../reorder';

/* SPEC 14.5: the decisions of reordering that need no DOM. */

const rows = fixturePlan({ canEdit: true }).activities;
const START = fixturePlan({ canEdit: true }).serviceStartMinutes;
const title = (list: readonly PlanActivity[]) => list.map((row) => row.titleText);

describe('movesBetween', () => {
  /** Makes each move and checks the rows it says it passed are the ones beside it, then takes them all back. */
  const walk = (before: number[], after: number[], moved: number[]) => {
    const moves = movesBetween(before, after, new Set(moved));
    let order = before.filter((id) => after.includes(id));
    for (const { id, direction, passed } of moves) {
      const from = order.indexOf(id);
      const to = from + (direction === 'down' ? passed.length : -passed.length);
      expect(passed).toEqual(direction === 'down' ? order.slice(from + 1, to + 1) : order.slice(to, from).reverse());
      order = moveTo(order, from, to);
    }
    expect(order).toEqual(after.filter((id) => before.includes(id)));
    for (const { id, direction, passed } of [...moves].reverse()) {
      const from = order.indexOf(id);
      order = moveTo(order, from, from + (direction === 'down' ? -passed.length : passed.length));
    }
    expect(order).toEqual(before.filter((id) => after.includes(id)));
    return moves;
  };
  const orders = (ids: number[]): number[][] => (ids.length < 2 ? [ids] : ids.flatMap((first) => orders(ids.filter((id) => id !== first)).map((rest) => [first, ...rest])));

  it('takes any order to any other and back, also when rows cross', () => {
    for (const after of orders([1, 2, 3, 4, 5])) walk([1, 2, 3, 4, 5], after, [1, 2, 3, 4, 5]);
  });

  it('moves only the rows that changed place', () => {
    expect(walk([1, 2, 3, 4, 5], [3, 1, 5, 2, 4], [3, 5]).map((move) => move.id)).toEqual([3, 5]);
    expect(walk([1, 2, 3], [1, 2, 3], [2])).toEqual([]);
  });

  it('leaves out rows removed or added by the same Save', () => {
    expect(walk([1, 2, 3, 4], [9, 4, 1, 3], [4])).toEqual([{ id: 4, direction: 'up', passed: [3, 1] }]);
  });
});

describe('moveTo and stepsBetween', () => {
  it('moves one row and leaves the input alone', () => {
    const before = rows.map((row) => row.id);
    const moved = moveTo(rows, 2, 0);
    expect(moved.map((row) => row.id).slice(0, 3)).toEqual([before[2], before[0], before[1]]);
    expect(rows.map((row) => row.id)).toEqual(before);
  });

  it('clamps the target to the list and ignores a source that is not there', () => {
    expect(moveTo([1, 2, 3], 0, 99)).toEqual([2, 3, 1]);
    expect(moveTo([1, 2, 3], 2, -4)).toEqual([3, 1, 2]);
    expect(moveTo([1, 2, 3], 5, 0)).toEqual([1, 2, 3]);
    expect(moveTo([1, 2, 3], -1, 0)).toEqual([1, 2, 3]);
  });

  it('turns a move into the single steps the existing move path takes', () => {
    expect(stepsBetween(2, 5)).toEqual(['down', 'down', 'down']);
    expect(stepsBetween(5, 3)).toEqual(['up', 'up']);
    expect(stepsBetween(4, 4)).toEqual([]);
  });
});

describe('the drag', () => {
  const measured = [0, 100, 200, 300].map((top) => ({ top, height: 100 }));

  it('lands where the lifted row\'s centre has passed the centres of the rows above it', () => {
    // Lifting row 0: its centre must pass row 1's centre (150) to take slot 1.
    expect(slotIndex(measured, 0, 50)).toBe(0);
    expect(slotIndex(measured, 0, 149)).toBe(0);
    expect(slotIndex(measured, 0, 151)).toBe(1);
    expect(slotIndex(measured, 0, 999)).toBe(3);
    expect(slotIndex(measured, 3, -50)).toBe(0);
    expect(slotIndex(measured, 3, 249)).toBe(2);
  });

  it('opens the slot: neighbours between the old and the new place slide by the lifted height', () => {
    // Row 1 goes down to slot 3: rows 2 and 3 slide up, the rest stay.
    expect([0, 1, 2, 3, 4].map((i) => slotShift(i, 1, 3, 80))).toEqual([0, 0, -80, -80, 0]);
    // Row 3 goes up to slot 1: rows 1 and 2 slide down.
    expect([0, 1, 2, 3, 4].map((i) => slotShift(i, 3, 1, 80))).toEqual([0, 80, 80, 0, 0]);
    expect([0, 1, 2].map((i) => slotShift(i, 1, 1, 80))).toEqual([0, 0, 0]);
  });

  it('lifts to 97% under 900 and 102% from 900', () => {
    expect(liftScale(false)).toBe(LIFT_SCALE_NARROW);
    expect(liftScale(true)).toBe(LIFT_SCALE_WIDE);
    expect([LIFT_SCALE_NARROW, LIFT_SCALE_WIDE]).toEqual([0.97, 1.02]);
  });

  it('scrolls near the edges up to 14 px a frame, and not at all over the header or in the middle', () => {
    const top = 120;
    const bottom = 800;
    expect(edgeScroll(400, top, bottom)).toBe(0);
    expect(edgeScroll(top - 10, top, bottom)).toBe(0);
    expect(edgeScroll(top, top, bottom)).toBe(-MAX_EDGE_SCROLL);
    expect(edgeScroll(bottom, top, bottom)).toBe(MAX_EDGE_SCROLL);
    expect(edgeScroll(bottom + 300, top, bottom)).toBe(MAX_EDGE_SCROLL);
    const slow = edgeScroll(top + EDGE_ZONE / 2, top, bottom);
    expect(slow).toBeLessThan(0);
    expect(slow).toBeGreaterThan(-MAX_EDGE_SCROLL);
    expect(MAX_EDGE_SCROLL).toBe(14);
  });

  it('cancels a release above the bottom edge of the header only', () => {
    expect(overCancelZone(60, 130)).toBe(true);
    expect(overCancelZone(129.9, 130)).toBe(true);
    expect(overCancelZone(130, 130)).toBe(false);
  });
});

describe('what a move does to the times', () => {
  it('reports the rows whose start changed, with the old time and which way they went', () => {
    // MC1 goes to the top: it starts earlier, and everything it jumped over starts later.
    const at = rows.findIndex((row) => row.id === ACT.mc1);
    const after = moveTo(rows, at, 0);
    const changes = timeChanges(rows, after, START);
    const mc1 = rows[at];
    expect(changes.get(mc1.id)).toEqual({ was: '9:15 AM', direction: 'earlier' });
    expect(changes.get(rows[0].id)?.direction).toBe('later');
    expect(changes.get(rows[0].id)?.was).toBe('8:00 AM');
    // Rows after the old position keep their start: the same total time sits before them.
    expect(changes.has(rows[at + 1].id)).toBe(false);
  });

  it('reports nothing when nothing moved', () => {
    expect(timeChanges(rows, rows, START).size).toBe(0);
  });

  it('previews the new order with new start times and never changes a duration', () => {
    const preview = previewMove(rows, 8, 7, START);
    expect(title(preview.order).slice(6, 9)).toEqual([rows[6].titleText, rows[8].titleText, rows[7].titleText]);
    expect(preview.order.map((row) => row.durationMinutes)).toEqual(moveTo(rows, 8, 7).map((row) => row.durationMinutes));
    expect(preview.changes.size).toBe(2);
  });
});

describe('words and keys', () => {
  it('announces a move and an undo in the 14.5 wording', () => {
    expect(movedMessage('MC1', 2, 13, 8 * 60 + 10)).toBe('MC1 moved to position 2 of 13. Starts 8:10 AM.');
    expect(undoneMessage('MC1', 8, 13, 9 * 60 + 15)).toBe('Undid the move of MC1. It is at position 8 of 13. Starts 9:15 AM.');
  });

  it('compares two orders by their ids', () => {
    expect(orderKey([3, 1, 2])).toBe('3,1,2');
    expect(orderKey([3, 1, 2])).not.toBe(orderKey([1, 3, 2]));
  });
});
