import { describe, expect, it } from '@jest/globals';
import { comparableTitle, indexSongs, planActivity, removeKeyNote } from './plan';

const songs = indexSongs([
  { id: 1, title: 'Morning Mercies' },
  { id: 2, title: "I've Got Joy (Live)" },
  { id: 3, title: 'Harbour Light' },
  { id: 4, title: 'Harbour Light (Acoustic)' },
  { id: 5, title: 'River Song' },
  { id: 6, title: 'Open Gate (CCLI 1234567)' },
]);
const plan = (title: string, values: Record<string, string> = {}) =>
  planActivity({ id: 10, title, values: { ACTIVITYTITLE: title, ...values } }, songs);
const changes = (title: string, values?: Record<string, string>) => {
  const result = plan(title, values);
  return result.kind === 'change' ? Object.fromEntries(result.changes.map((c) => [c.field, c.value])) : result;
};

describe('what the backfill changes', () => {
  it('moves the key out of the title of a linked song', () => {
    expect(changes('Morning Mercies (E)', { SONGITEMID: '1' })).toEqual({ SONGKEYS: 'E', ACTIVITYTITLE: 'Morning Mercies' });
  });
  it('keeps several keys in order and links the one song that fits', () => {
    expect(changes('I’ve got joy (B♭ – B-C)')).toEqual({ SONGITEMID: '2', SONGKEYS: 'Bb-B-C', ACTIVITYTITLE: 'I’ve got joy' });
  });
  it('keeps a note that is not a key, on either side', () => {
    expect(changes('River Song (E) (as tag just chorus)')).toMatchObject({ SONGKEYS: 'E', ACTIVITYTITLE: 'River Song (as tag just chorus)' });
    expect(changes('River Song (Reprise) (E)')).toMatchObject({ SONGKEYS: 'E', ACTIVITYTITLE: 'River Song (Reprise)' });
  });
  it('reads "- Key C#" at the end, and matches a library title that carries a CCLI number', () => {
    expect(changes('Open Gate - Key C#')).toEqual({ SONGITEMID: '6', SONGKEYS: 'C#', ACTIVITYTITLE: 'Open Gate' });
    expect(changes('Open Gate – key of c#-d', { SONGITEMID: '6' })).toEqual({ SONGKEYS: 'C#-D', ACTIVITYTITLE: 'Open Gate' });
    expect(changes('<p>Open Gate - Key C#</p>')).toMatchObject({ ACTIVITYTITLE: '<p>Open Gate</p>' });
  });
  it('keeps the formatting of the title and records what was there', () => {
    const title = '<p><strong>River Song</strong> (Bb)</p>';
    const result = plan(title, { SONGITEMID: '5' });
    expect(result).toMatchObject({ kind: 'change', newTitle: 'River Song' });
    expect(result.kind === 'change' && result.changes[1]).toEqual({
      itemId: 10, field: 'ACTIVITYTITLE', baseValue: title, value: '<p><strong>River Song</strong></p>',
    });
  });
  it.each([['0', '0'], ['', null]])('sends the stored song %j as the value the Save compares with', (stored, base) => {
    const result = plan('River Song', { SONGITEMID: stored });
    expect(result).toMatchObject({ changes: [{ field: 'SONGITEMID', baseValue: base }], before: { title: 'River Song', song: stored, keys: '' } });
  });
  it.each([['0', 'music-row'], ['', 'name']])('links a song named with no key (stored %j, %s)', (stored, evidence) => {
    expect(plan('River Song', { SONGITEMID: stored })).toMatchObject({ kind: 'change', keys: null, linked: { id: 5 }, evidence });
  });
});

describe('what it lists for a person', () => {
  it.each([
    ['Harbour Light (E)', {}, 'several-library-songs'],
    ['Unknown Song (E)', {}, 'no-library-song'],
    ['Unknown Song', { SONGITEMID: '0' }, 'no-library-song'],
    ['River Song / Morning Mercies (E)', {}, 'two-songs-in-title'],
    ['River Song (E)', { SONGITEMID: '1' }, 'linked-song-does-not-fit'],
    ['River Song (E)', { SONGITEMID: '99' }, 'linked-song-not-in-library'],
    ['River Song (E) (Bb)', {}, 'several-keys-notes'],
    ['River Song (D) - Key E', {}, 'several-keys-notes'],
    ['River Song - Key E (as tag)', {}, 'no-library-song'],
    ['River Song (E#)', {}, 'key-not-in-list'],
    ['River Song (Key of E)', {}, 'key-written-another-way'],
    ['River Song (E major)', {}, 'key-written-another-way'],
    ['River Song (E)', { SONGKEYS: 'D' }, 'key-already-stored'],
    ['River Song', { SONGITEMID: '0', SONGKEYS: 'D' }, 'key-already-stored'],
    ['<p>River Song (<b>E</b>)</p>', {}, 'title-cannot-be-split'],
  ])('%s %j: %s', (title, values, reason) => {
    expect(plan(title, values as Record<string, string>)).toMatchObject({ kind: 'unclear', reason });
  });
});

describe('what it leaves alone', () => {
  it.each([
    ['Welcome', {}],
    ['Offering (Host)', {}],
    ['River Song', { SONGITEMID: '5' }],
    ['River Song', { SONGITEMID: '5', SONGKEYS: 'E' }],
    ['River Song (E)', { SECTION: 'none' }],
    ['Roster: River Song (E)', {}],
    ['', {}],
  ])('%s %j', (title, values) => {
    expect(plan(title, values as Record<string, string>)).toEqual({ kind: 'none' });
  });
});

it('compares titles without brackets, case and punctuation, in any script', () => {
  expect(comparableTitle("I've Got JOY! (Live)")).toBe('ive got joy');
  expect(comparableTitle('주님 (E)')).toBe('주님');
});
it('refuses to cut a note that stands twice', () => {
  expect(removeKeyNote('A (E) B (E)', '(E)')).toBeNull();
});
