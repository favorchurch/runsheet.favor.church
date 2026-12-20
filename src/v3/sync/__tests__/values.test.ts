import { htmlToPlainText } from '@/lib/richText';
import { joinPeople, minutesToStored, parseMinutes, splitPeople, titleToStored, validateLocalField } from '../values';

describe('field values', () => {
  it('stores a typed title as text, never as markup', () => {
    const stored = titleToStored('Q&A <live> "now"');
    expect(stored).toBe('Q&amp;A &lt;live&gt; &quot;now&quot;');
    expect(htmlToPlainText(stored)).toBe('Q&A <live> "now"');
  });

  it('reads and writes people as the runsheet stores them, guests included', () => {
    const tokens = splitPeople('Ana Lopez; Sam Tan (guest)\nLiza Ramos,');
    expect(tokens.map((t) => t.name)).toEqual(['Ana Lopez', 'Sam Tan', 'Liza Ramos']);
    expect(tokens[1].isGuest).toBe(true);
    expect(joinPeople(tokens)).toBe('Ana Lopez, Sam Tan (guest), Liza Ramos');
    expect(splitPeople('  ')).toEqual([]);
  });

  it('accepts whole minutes from 0 to a day', () => {
    expect(parseMinutes(' 47 ')).toBe(47);
    expect(parseMinutes('0')).toBe(0);
    expect(parseMinutes('1440')).toBe(1440);
    expect(parseMinutes('1441')).toBeNull();
    expect(parseMinutes('4.5')).toBeNull();
    expect(parseMinutes('')).toBeNull();
    expect(parseMinutes('-3')).toBeNull();
  });

  it('takes optional seconds as minutes:seconds (issue 355)', () => {
    expect(parseMinutes('3:17')).toBeCloseTo(197 / 60, 10);
    expect(parseMinutes('3:00')).toBe(3);
    expect(parseMinutes('0:45')).toBe(0.75);
    expect(parseMinutes('1440:00')).toBe(1440);
    expect(parseMinutes('1440:01')).toBeNull();
    expect(parseMinutes('3:60')).toBeNull();
    expect(parseMinutes('3:5')).toBeNull();
    expect(parseMinutes('3:')).toBeNull();
    expect(parseMinutes(':17')).toBeNull();
    expect(minutesToStored('045')).toBe('45');
    expect(Number(minutesToStored('3:17')) * 60).toBeCloseTo(197, 3);
    expect(minutesToStored('3:7')).toBe('3:7');
    // The save engine checks the stored form: "3.283333" is 3:17; typed text that is not a duration is not.
    expect(minutesToStored('3:17')).toBe('3.283333');
    expect(validateLocalField('DURATION', '3.283333')).toBeNull();
    expect(validateLocalField('DURATION', '45')).toBeNull();
    expect(validateLocalField('DURATION', '3:75')).toMatch(/3:17/);
    expect(validateLocalField('DURATION', '4.5')).toMatch(/3:17/);
    expect(validateLocalField('DURATION', '3.17')).toMatch(/3:17/);
    expect(validateLocalField('DURATION', '')).toMatch(/3:17/);
  });

  it('requires a title', () => {
    expect(validateLocalField('ACTIVITYTITLE', '<p> </p>')).toMatch(/title/);
    expect(validateLocalField('ACTIVITYTITLE', 'Sermon')).toBeNull();
    expect(validateLocalField('LIGHTING', '')).toBeNull();
  });
});
