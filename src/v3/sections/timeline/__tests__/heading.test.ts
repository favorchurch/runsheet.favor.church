import type { TimingRow } from '@/lib/v3/plan/sections';
import { foldedHeadingIndex, headingTimes } from '../heading';

const heading = (section: NonNullable<TimingRow['section']>): TimingRow => ({ durationMinutes: 0, section });
const activity = (durationMinutes: number): TimingRow => ({ durationMinutes });

describe('headingTimes', () => {
  it('words the set time on the reader\'s clock, and seconds over or free', () => {
    const rows = [heading({ kind: 'end', minutes: 10 }), activity(5), activity(6 + 17 / 60)];
    expect(headingTimes(rows, 0, 9 * 60)).toEqual({ setTime: 'Ends 9:10 AM', off: '1 min 17 s over' });
    expect(headingTimes([heading({ kind: 'length', minutes: 20 }), activity(19.5)], 0, 0)).toEqual({ setTime: '20 min', off: '30 s free' });
  });

  it('says nothing when the rows fill the set time, when there is none, and for an activity', () => {
    expect(headingTimes([heading({ kind: 'length', minutes: 10 }), activity(3 + 17 / 60), activity(6 + 43 / 60)], 0, 0).off).toBe('');
    expect(headingTimes([heading({ kind: 'none' }), activity(5)], 0, 0)).toEqual({ setTime: '', off: '' });
    expect(headingTimes([activity(5)], 0, 0)).toEqual({ setTime: '', off: '' });
  });
});

describe('foldedHeadingIndex', () => {
  const rows = [activity(1), heading({ kind: 'none' }), activity(1), activity(1), heading({ kind: 'none' }), activity(1)];

  it('is the heading of the section the first row shown belongs to', () => {
    expect(foldedHeadingIndex(rows, 3)).toBe(1);
    expect(foldedHeadingIndex(rows, 2)).toBe(1);
    expect(foldedHeadingIndex(rows, rows.length)).toBe(4);
  });

  it('is nothing when that row is a heading, or no heading is folded', () => {
    expect(foldedHeadingIndex(rows, 4)).toBe(-1);
    expect(foldedHeadingIndex(rows, 1)).toBe(-1);
    expect(foldedHeadingIndex(rows, 0)).toBe(-1);
    expect(foldedHeadingIndex([], 0)).toBe(-1);
  });
});
