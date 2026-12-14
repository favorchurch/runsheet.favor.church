import { describe, expect, it } from '@jest/globals';
import { computePlannedTimes, computeRipple } from './timeline';

const plan = {
  serviceStartMinutes: 9 * 60,
  activities: [
    { id: 1, durationMinutes: 5 },
    { id: 2, durationMinutes: 20 },
    { id: 3, durationMinutes: 0 },
    { id: 4, durationMinutes: 35 },
  ],
};

describe('computePlannedTimes', () => {
  it('starts each activity when the previous one ends', () => {
    expect(computePlannedTimes(plan.activities, 540)).toEqual([
      { id: 1, plannedStartMinutes: 540, plannedEndMinutes: 545 },
      { id: 2, plannedStartMinutes: 545, plannedEndMinutes: 565 },
      { id: 3, plannedStartMinutes: 565, plannedEndMinutes: 565 },
      { id: 4, plannedStartMinutes: 565, plannedEndMinutes: 600 },
    ]);
  });

  it('treats negative or invalid durations as zero', () => {
    expect(computePlannedTimes([{ id: 1, durationMinutes: -5 }, { id: 2, durationMinutes: Number.NaN }], 0)).toEqual([
      { id: 1, plannedStartMinutes: 0, plannedEndMinutes: 0 },
      { id: 2, plannedStartMinutes: 0, plannedEndMinutes: 0 },
    ]);
  });
});

describe('computeRipple', () => {
  it.each([
    // label, itemId, newDuration, newStart, newEnd, moved, newPlannedEnd, delta
    ['first activity longer', 1, 10, 540, 550, 3, 605, 5],
    ['first activity shorter', 1, 2, 540, 542, 3, 597, -3],
    ['middle activity longer', 2, 30, 545, 575, 2, 610, 10],
    ['zero-length activity given time', 3, 4, 565, 569, 1, 604, 4],
    ['last activity longer moves nothing', 4, 40, 565, 605, 0, 605, 5],
    ['unchanged duration moves nothing', 2, 20, 545, 565, 0, 600, 0],
    ['negative duration counts as zero', 2, -10, 545, 545, 2, 580, -20],
    ['fractional minutes', 1, 5.5, 540, 545.5, 3, 600.5, 0.5],
  ])('%s', (_label, itemId, newDuration, newStart, newEnd, moved, newPlannedEnd, delta) => {
    expect(computeRipple(plan, itemId, newDuration)).toEqual({
      itemId,
      newStartMinutes: newStart,
      newEndMinutes: newEnd,
      movedCount: moved,
      newPlannedEndMinutes: newPlannedEnd,
      deltaMinutes: delta,
    });
  });

  it('returns null for an activity not in the plan', () => {
    expect(computeRipple(plan, 99, 10)).toBeNull();
  });

  it('does not change the plan it is given', () => {
    const before = JSON.stringify(plan);
    computeRipple(plan, 2, 99);
    expect(JSON.stringify(plan)).toBe(before);
  });
});
