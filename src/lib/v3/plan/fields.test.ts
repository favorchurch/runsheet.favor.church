import { describe, expect, it } from '@jest/globals';
import type { PlanFieldKind } from './types';
import { canonicalFieldKey, fieldValuesEqual, normalizeFieldValue, resolveFieldKind, validateFieldValue } from './fields';

const columns = [
  { key: 'PLATFORM', fieldTypeId: 18 },
  { key: 'AUDIO', fieldTypeId: 1 },
  { key: 'SIBLINGKEY', fieldTypeId: 1 },
  { key: 'PreacherNotes', fieldTypeId: 1 },
];

describe('canonicalFieldKey', () => {
  it.each([
    ['title', 'ACTIVITYTITLE'],
    ['duration', 'DURATION'],
    ['songItemId', 'SONGITEMID'],
    [' AUDIO ', 'AUDIO'],
  ])('%s -> %s', (field, key) => expect(canonicalFieldKey(field)).toBe(key));
});

describe('resolveFieldKind', () => {
  it.each([
    ['ACTIVITYTITLE', 'title'],
    ['DURATION', 'duration'],
    ['SONGITEMID', 'song'],
    ['PLATFORM', 'person'],
    ['AUDIO', 'richText'],
    ['SIBLINGKEY', null],
    ['PreacherNotes', null],
    ['MISSING', null],
  ])('%s is %s', (key, kind) => expect(resolveFieldKind(key, columns)).toBe(kind));

  it('uses a plan column kind when given', () => {
    expect(resolveFieldKind('HOST', [{ key: 'HOST', kind: 'person' }])).toBe('person');
  });
});

describe('fieldValuesEqual', () => {
  it.each([
    ['duration', '20', '20.0', true],
    ['duration', '', '0', true],
    ['duration', '5', '6', false],
    ['song', '', 'abc', false],
    ['song', 'abc', 'abc', true],
    ['song', 'abc', 'xyz', false],
    ['song', '0', '', false],
    ['duration', 'abc', '0', false],
    ['duration', '', 'abc', false],
    ['duration', 'abc', 'abc', true],
    ['duration', '-5', '0', false],
    ['duration', '-0', '0', true],
    ['duration', '1e3', '1000', true],
    ['duration', 'Infinity', '0', false],
    ['duration', ' abc ', 'abc', true],
    ['song', '12', '12', true],
    ['richText', '<span style="color: red">a</span>', '<span style="color:#ff0000;">a</span>', true],
    ['richText', '<span style="color: #F00; ">a</span>', '<span style="COLOR:#ff0000">a</span>', true],
    ['richText', '<span style="color: rgb(255, 0, 0)">a</span>', '<span style="color:#ff0000;">a</span>', true],
    ['richText', '<span style="color: red">a</span>', '<span style="color:#0000ff;">a</span>', false],
    ['richText', '<span style="color: red">a</span>', '<span style="background-color:#ff0000;">a</span>', false],
    ['richText', '<p>a</p>', '<p><strong>a</strong></p>', false],
    ['richText', '<span style="color: red !important">a</span>', '<span style="color:#ff0000 !important;">a</span>', true],
    ['richText', '<span style="border: 1px solid RED">a</span>', '<span style="border:1px solid #ff0000">a</span>', true],
    ['richText', "<span style=' color: red '>a</span>", '<span style="color:#ff0000">a</span>', true],
    ['richText', '<span style="color:red;font-weight:bold">a</span>', '<span style="font-weight:bold;color:#ff0000">a</span>', false],
    ['richText', '<span style="color: rgb(256, 0, 0)">a</span>', '<span style="color:#1000000">a</span>', false],
    ['richText', '<span data-style="color: red">a</span>', '<span data-style="color:#ff0000">a</span>', false],
    ['richText', '<span style="color: #abcdef">a</span>', '<span style="color:#ABCDEF">a</span>', false],
    ['richText', '<p><em>a</em></p>', '<p><strong>a</strong></p>', false],
    ['richText', '<p>a</p> ', '<p>a</p>', true],
    ['richText', null, '', true],
    ['richText', '<p>a</p>', '<p>b</p>', false],
    ['richText', '<P><b>a</b></P>', '<p><strong>a</strong></p>', true],
    ['richText', "<span style='color: red'>a &amp; b</span>", '<span style="color: red">a & b</span>', true],
    ['richText', '<p>a</p>\n<p>b</p>', '<p>a</p><p>b</p>', true],
    ['richText', '<p><strong>a</strong></p>', '<p>a</p>', false],
    ['richText', '<p style="color: red">a</p>', '<p style="color: blue">a</p>', false],
    ['title', '<p>A&nbsp;B</p>', '<p>A B</p>', true],
    ['person', 'A  B', 'A B', false],
  ] as Array<[PlanFieldKind, string | null, string, boolean]>)('%s %j vs %j -> %s', (kind, a, b, equal) => expect(fieldValuesEqual(kind, a, b)).toBe(equal));
});

describe('validateFieldValue', () => {
  it.each([
    ['duration', '15', null],
    ['duration', '1440', null],
    ['duration', '1441', 'Duration must be a number of minutes between 0 and 1440.'],
    ['duration', 'abc', 'Duration must be a number of minutes between 0 and 1440.'],
    ['duration', '', 'Duration must be a number of minutes between 0 and 1440.'],
    ['song', '', null],
    ['song', '42', null],
    ['song', '4.2', 'Invalid song.'],
    ['title', '<p>Hi</p>', null],
    ['title', '<p></p>', 'Title is required.'],
    ['richText', '<p><strong>ok</strong></p>', null],
  ] as Array<[PlanFieldKind, string, string | null]>)('%s %j', (kind, value, error) => expect(validateFieldValue(kind, value)).toBe(error));

  it('accepts exactly "0" for a song only while restoring', () => {
    expect(validateFieldValue('song', '0', { restoring: true })).toBeNull();
    expect(validateFieldValue('song', '0')).toBe('Invalid song.');
    expect(validateFieldValue('song', '0', { restoring: false })).toBe('Invalid song.');
  });

  it.each([
    ['song', ' 0'],
    ['song', '00'],
    ['song', '0.0'],
    ['song', '-0'],
    ['song', '-1'],
    ['song', '4.2'],
    ['song', 'abc'],
    ['duration', ''],
    ['duration', '1441'],
    ['title', '<p></p>'],
    ['title', '<p onclick="x">Hi</p>'],
    ['richText', '<script>x</script>'],
    ['person', '<script>x</script>'],
  ] as Array<[PlanFieldKind, string]>)('still refuses %s %j while restoring', (kind, value) => {
    expect(validateFieldValue(kind, value, { restoring: true })).not.toBeNull();
  });

  it('keeps "0" (music, no song yet) different from an empty song (not music)', () => {
    expect(normalizeFieldValue('song', '0')).not.toBe(normalizeFieldValue('song', ''));
  });

  it('rejects unsanitised markup', () => {
    expect(validateFieldValue('richText', '<script>x</script>')).toMatch(/not sanitised/);
    expect(validateFieldValue('title', '<p onclick="x">Hi</p>')).toMatch(/not sanitised/);
  });
});
