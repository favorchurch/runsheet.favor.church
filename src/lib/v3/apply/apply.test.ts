import { describe, expect, it } from '@jest/globals';
import { fieldFit, personNames, readableValue } from './fit';
import { matchApplyRows, type MatchRow } from './match';
import { applyTargetOf, byServiceTime, isApplyPair } from './targets';
import type { ApplyChange } from './types';

const row = (id: number, title: string, siblingKey?: string): MatchRow => ({ id, title, siblingKey });
const edit = (itemId: number, field = 'AUDIO', before = '', after = 'x'): ApplyChange => ({ id: `${itemId}-${field}`, kind: 'field', itemId, field, before, after });

describe('matching a saved change to another service', () => {
  it('matches a renamed row by its old title and a deleted row added back by its key', () => {
    const { before } = matchApplyRows(
      [row(1, 'Praise')],
      9,
      [row(11, '<p>Worship</p>'), row(12, 'Giving', 'k2')],
      [edit(1, 'title', 'Worship', 'Praise'), { id: 'd', kind: 'delete', itemId: 2, title: 'Offering', siblingKey: 'k2' }],
    );
    expect([...before]).toEqual([[1, 11], [2, 12]]);
  });

  it.each([
    ['a title twice in the target', [row(1, 'Welcome')], [row(11, 'Welcome'), row(12, 'Welcome')]],
    ['a key twice in the target, even with a unique title', [row(1, 'Welcome', 'k')], [row(11, 'Welcome', 'k'), row(12, 'Other', 'k')]],
    ['a key twice in the source', [row(1, 'Welcome', 'k'), row(2, 'Again', 'k')], [row(11, 'Welcome', 'k')]],
    ['a title twice in the source', [row(1, 'Welcome'), row(2, 'Welcome')], [row(11, 'Welcome')]],
    ['an empty title', [row(1, '<p></p>')], [row(11, '')]],
  ])('picks no row for %s', (_label, source, target) => {
    expect(matchApplyRows(source, 9, target, [edit(1)]).before.has(1)).toBe(false);
  });

  it('does not give a row another activity holds by key to a title match', () => {
    const { before } = matchApplyRows([row(1, 'Offering', 'k'), row(2, 'Giving')], 9, [row(11, 'Giving', 'k')], [edit(2)]);
    expect([...before]).toEqual([[1, 11]]);
  });

  it('offers the new title only as a second match, for a rename the target already took', () => {
    const matches = matchApplyRows([row(1, 'Praise')], 9, [row(11, 'Praise')], [edit(1, 'ACTIVITYTITLE', 'Worship', 'Praise')]);
    expect([...matches.before]).toEqual([]);
    expect([...matches.renamed]).toEqual([[1, 11]]);
  });
});

describe('how a value fits', () => {
  it('is same, ready or replace by stored value', () => {
    expect(fieldFit('duration', '3.283333333333333', '2', '3.283333')).toBe('same');
    expect(fieldFit('richText', '<p><b>Mics</b></p>', '<p><strong>Mics</strong></p>', 'x')).toBe('ready');
    expect(fieldFit('person', 'Sam', 'Jo', 'Alex')).toBe('replace');
  });

  it('reads stored values as a person would', () => {
    expect(readableValue('richText', '<p>House   <em>lights</em></p>')).toBe('House lights');
    expect(readableValue('richText', '<p></p>')).toBe('Blank');
    expect(readableValue('duration', '')).toBe('Blank');
    expect(readableValue('duration', '3.283333')).toBe('3:17');
    expect(readableValue('song', '12')).toBe('Song #12');
    expect(readableValue('person', 'Jo, 0f8fad5b-d9cb-469f-a165-70867728950e')).toBe('Jo, Unknown person');
    expect(personNames('12345; Alex (guest)')).toBe('Unknown person; Alex (guest)');
  });
});

describe('which services changes may go to', () => {
  const source = { channelId: 1, name: 'MNL Service // August 16, 2026 // 9AM' };
  it.each([
    ['another time the same day', 'MNL Service // August 16, 2026 // 4PM', true],
    ['another campus', 'BNE Service // August 16, 2026 // 4PM', false],
    ['another day', 'MNL Service // August 23, 2026 // 4PM', false],
    ['a Grow runsheet', 'MNL Grow // August 16, 2026 // 7PM', false],
    ['a template', 'MNL // Events // August 16, 2026 // Runsheet Master Template', false],
  ])('%s', (_label, name, expected) => {
    expect(isApplyPair(source, { channelId: 2, name })).toBe(expected);
  });

  it('never pairs a service with itself, and offers nothing from Grow', () => {
    expect(isApplyPair(source, source)).toBe(false);
    expect(isApplyPair({ channelId: 3, name: 'MNL Grow // August 16, 2026 // 7PM' }, source)).toBe(false);
  });

  it('orders by the time in the name, unnamed times last', () => {
    const targets = ['4PM', '11AM', ''].map((time, i) => applyTargetOf({ channelId: i + 1, name: `MNL Service // August 16, 2026${time && ` // ${time}`}` }));
    expect(targets.sort(byServiceTime).map((t) => t.time)).toEqual(['11AM', '4PM', '']);
  });
});
