import { htmlToPlainText } from '@/lib/richText';
import { joinPeople, parseMinutes, splitPeople, titleToStored, validateLocalField } from '../values';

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

  it('requires a title', () => {
    expect(validateLocalField('ACTIVITYTITLE', '<p> </p>')).toMatch(/title/);
    expect(validateLocalField('ACTIVITYTITLE', 'Sermon')).toBeNull();
    expect(validateLocalField('LIGHTING', '')).toBeNull();
  });
});
