/**
 * @jest-environment jsdom
 */
import { describe, expect, it } from '@jest/globals';
import { prepareSaveFieldInput, sanitizeFieldValueForSave } from './clientSave';
import { findDisallowedMarkup } from './richTextGuard';

const plan = {
  columns: [
    { key: 'PLATFORM', name: 'Anchor', kind: 'person' as const },
    { key: 'AUDIO', name: 'Audio', kind: 'richText' as const },
  ],
};

describe('sanitizeFieldValueForSave', () => {
  it.each([
    ['<p>ok</p><script>alert(1)</script>'],
    ['<img src=x onerror=alert(1)><p>x</p>'],
    ['<p onclick="alert(1)" style="color: red">x</p>'],
    ['<a href="javascript:alert(1)">x</a>'],
    ['<iframe src="https://evil.test"></iframe><p>y</p>'],
    ['<p>a</p><!-- hidden -->'],
    ['<svg><script>1</script></svg>'],
  ])('produces output the server accepts for %j', (dirty) => {
    const clean = sanitizeFieldValueForSave('richText', dirty);
    expect(findDisallowedMarkup(clean)).toBeNull();
  });

  it('keeps the formatting the editor produces', () => {
    const html = '<p style="text-align: center"><strong>B</strong> <em>I</em> <u>U</u> <s>S</s></p><ul><li>one</li></ul>';
    expect(sanitizeFieldValueForSave('title', html)).toBe(html);
  });

  it('leaves plain values alone', () => {
    expect(sanitizeFieldValueForSave('person', 'Tom & Jerry')).toBe('Tom & Jerry');
    expect(sanitizeFieldValueForSave('duration', '5')).toBe('5');
  });
});

describe('prepareSaveFieldInput', () => {
  const base = { channelId: 1, itemId: 2, baseValue: '' };

  it('sanitises rich-text fields and titles', () => {
    expect(prepareSaveFieldInput(plan, { ...base, field: 'AUDIO', value: '<p>x</p><script>1</script>' }).value).toBe('<p>x</p>');
    expect(prepareSaveFieldInput(plan, { ...base, field: 'title', value: '<p onclick="1">T</p>' }).value).toBe('<p>T</p>');
  });

  it('does not touch people or unknown fields', () => {
    expect(prepareSaveFieldInput(plan, { ...base, field: 'PLATFORM', value: 'A & B' }).value).toBe('A & B');
    expect(prepareSaveFieldInput(plan, { ...base, field: 'NOPE', value: '<script>' }).value).toBe('<script>');
  });
});
