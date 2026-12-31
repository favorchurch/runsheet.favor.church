import { describe, expect, it } from '@jest/globals';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { changeSectionTiming, convertToActivity, convertToSection } from './builders';
import { endsTooEarly } from './timing';
import { sectionSummary, sectionWords } from './words';

const row = (id: number, fields: Record<string, string>): Pick<PlanActivity, 'id' | 'fields'> => ({ id, fields });
const fast = row(2, { DURATION: '18', PLATFORM: 'Jo Leader' });

describe('builders', () => {
  it('a convert writes the set time and 0 minutes, the songs their share, and the next heading', () => {
    expect(
      convertToSection(fast, {
        section: { kind: 'end', minutes: 75 },
        songs: [
          { row: row(3, { DURATION: '0' }), minutes: 3 + 17 / 60 },
          { row: row(4, { DURATION: '10' }), minutes: 10 },
        ],
        next: { beforeItemId: 5, title: 'After Fast Songs' },
      }),
    ).toEqual({
      fields: [
        { itemId: 2, field: 'SECTION', baseValue: null, value: 'end:75' },
        { itemId: 2, field: 'DURATION', baseValue: '18', value: '0' },
        // 3:17 in the stored form; the song already at its share is left out.
        { itemId: 3, field: 'DURATION', baseValue: '0', value: '3.283333' },
      ],
      insert: { beforeItemId: 5, title: 'After Fast Songs', section: { kind: 'none' } },
    });
  });

  it('a timing change and a convert back write only the set time', () => {
    const heading = row(2, { SECTION: 'end:75' });
    expect(changeSectionTiming(heading, { kind: 'length', minutes: 20 })).toEqual({
      fields: [{ itemId: 2, field: 'SECTION', baseValue: 'end:75', value: 'length:20' }],
    });
    expect(convertToActivity(heading)).toEqual({ fields: [{ itemId: 2, field: 'SECTION', baseValue: 'end:75', value: '' }] });
    expect(changeSectionTiming(heading, { kind: 'end', minutes: 75 })).toEqual({ fields: [] });
  });
});

describe('words', () => {
  it.each([
    [null, 'end:75', 'Converted "Fast Songs" to a section, ends 9:15 AM'],
    ['', 'length:20', 'Converted "Fast Songs" to a section, 20 min'],
    ['', 'none', 'Converted "Fast Songs" to a section'],
    ['end:75', '', 'Converted "Fast Songs" to an activity'],
    ['end:75', 'length:20', 'Set section time on "Fast Songs" to 20 min'],
    ['length:20', 'end:75', 'Set section time on "Fast Songs" to end 9:15 AM'],
    ['end:75', 'none', 'Removed the section time on "Fast Songs"'],
  ])('%s to %s', (before, after, line) => {
    expect(sectionSummary('Fast Songs', before, after, 8 * 60)).toBe(line);
  });

  it('counts an end from the start it is given, and says it is relative without one', () => {
    expect(sectionWords('end:75', 10 * 60)).toBe('Ends 11:15 AM');
    expect(sectionWords('end:75')).toBe('Ends 75 min after the start');
    expect(sectionWords('')).toBe('Not a section');
  });
});

describe('endsTooEarly', () => {
  const rows = (section: PlanActivity['section']) => [
    { id: 1, durationMinutes: 60 },
    { id: 2, durationMinutes: 0, section },
  ];

  const cases: Array<[PlanActivity['section'], number | null]> = [
    [{ kind: 'end', minutes: 59 }, 2],
    [{ kind: 'end', minutes: 60 }, 2],
    [{ kind: 'end', minutes: 61 }, null],
    [{ kind: 'length', minutes: 0 }, 2],
    [{ kind: 'length', minutes: 1 }, null],
    [{ kind: 'none' }, null],
  ];

  it.each(cases)('%o', (section, bad) => {
    expect(endsTooEarly(rows(section), new Set([2]))).toBe(bad);
  });

  it('judges only the headings asked about', () => {
    expect(endsTooEarly(rows({ kind: 'end', minutes: 1 }), new Set())).toBeNull();
  });
});
