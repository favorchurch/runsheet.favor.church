import { putBackLine, sinceLines, templateLine } from '../words';

const NOW = new Date(2026, 11, 13);

it('says the template’s size and last update', () => {
  const template = { id: 1, name: 'Sunday Service', activityCount: 18, updatedAt: '2026-12-02T23:59:00' };
  expect(templateLine(template, NOW)).toBe('18 activities · updated 2 Dec');
  expect(templateLine({ ...template, activityCount: 1, updatedAt: '2025-01-31' }, NOW)).toBe('1 activity · updated 31 Jan 2025');
  expect(templateLine({ ...template, updatedAt: null }, NOW)).toBe('18 activities');
});

it('says what comes back and what goes', () => {
  expect(putBackLine({ back: 13, go: 18 })).toBe('All 13 activities come back as they were, with their people, songs and notes. The 18 there now go.');
  expect(putBackLine({ back: 1, go: 0 })).toBe('The 1 activity comes back as it was, with its people, songs and notes.');
  expect(putBackLine({ back: 0, go: 1 })).toBe('The 1 there now goes.');
});

it('lists what was done since', () => {
  expect(sinceLines({ changes: [{ kind: 'added', activity: 'Offering' }, { kind: 'changed', activity: 'Sermon' }, { kind: 'removed', activity: 'MC1' }], moved: true })).toEqual([
    'Added: Offering',
    'Changed: Sermon',
    'Removed: MC1',
    'Activities moved',
  ]);
});
