import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { songPickWrites } from '../model';

const base = fixturePlan({ canEdit: true }).activities[0];
const row = { ...base, songItemId: 1, title: '<p>Song (Reprise) (Bb-B)</p>', titleText: 'Song (Reprise) (Bb-B)', songKeys: '', fields: { ACTIVITYTITLE: '<p>Song (Reprise) (Bb-B)</p>' } };

test('a different song removes only the title key in the same step', () => {
  expect(songPickWrites(row, 2, true)).toEqual([['SONGITEMID', '2'], ['ACTIVITYTITLE', '<p>Song (Reprise)</p>']]);
});

test('an unlinked song, the same song, stored keys, and disabled feature leave the title alone', () => {
  expect(songPickWrites({ ...row, songItemId: null }, 2, true)).toEqual([['SONGITEMID', '2']]);
  expect(songPickWrites(row, 1, true)).toEqual([]);
  expect(songPickWrites({ ...row, songKeys: 'C' }, 2, true)).toEqual([['SONGITEMID', '2']]);
  expect(songPickWrites(row, 2, false)).toEqual([['SONGITEMID', '2']]);
});

test('leaves an unsplittable stored title intact', () => {
  const title = '<p>Song (Reprise) (<b>Bb-B</b>)</p>';
  expect(songPickWrites({ ...row, title, fields: { ACTIVITYTITLE: title } }, 2, true)).toEqual([['SONGITEMID', '2']]);
});
