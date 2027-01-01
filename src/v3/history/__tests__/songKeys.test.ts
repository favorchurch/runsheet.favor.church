/** Putting a version back with a service's song key (runsheet 251): song and key return together. */
import { SONG_FIELD_KEY, type SaveFieldInput, type SaveFieldResult } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { fieldLabel, planRestore, readableSummary, STORED_VALUE_MAX } from '../model';
import { runWrites } from '../restore';

const ID = ACT.sermon;
const base = fixturePlan({ canEdit: true });

/** The runsheet as it reads now. */
const now = (song: string, keys: string) => ({
  ...base,
  loadedAt: '2026-12-31T00:00:00.000Z',
  activities: base.activities.map((a) =>
    a.id === ID ? { ...a, songItemId: Number(song) || null, fields: { ...a.fields, SONGITEMID: song, SONGKEYS: keys } } : a,
  ),
});

let next = 0;
const entry = (revision: number, entryIndex: number, fieldKey: string, beforeValue: string, afterValue: string): V3ChangeLogEntry => ({
  id: (next += 1),
  channelId: base.channelId,
  revision,
  entryIndex,
  itemId: ID,
  fieldKey,
  beforeValue,
  afterValue,
  summary: 'Changed',
  actorPersonId: 5,
  actorDisplayName: 'Ada',
  changedAt: '2026-12-30T00:00:00.000Z',
});

const writes = (log: V3ChangeLogEntry[], revision: number, song: string, keys: string) =>
  planRestore(log, revision, now(song, keys)).writes.map(({ field, baseValue, value }) => [field, baseValue, value]);

it('names changed, set and cleared keys in history', () => {
  const line = (before: string, after: string) => readableSummary({ ...entry(2, 0, 'SONGKEYS', before, after), summary: 'Updated SONGKEYS' }, base);
  expect(line('E', 'Bb-B')).toBe('Song key on "Sermon": E to Bb-B');
  expect(line('', 'E')).toBe('Set song key on "Sermon" to E');
  expect(line('E', '')).toBe('Cleared song key on "Sermon" (was E)');
});

describe('planRestore', () => {
  // Version 2 changed the key, version 3 the song, which cleared it.
  const log = [entry(3, 1, 'SONGKEYS', 'E', ''), entry(3, 0, 'SONGITEMID', '555', '556'), entry(2, 0, 'SONGKEYS', 'Bb', 'E')];

  it('writes the key after its song, though the key changed first', () => {
    expect(writes(log, 1, '556', '')).toEqual([['SONGITEMID', '556', '555'], ['SONGKEYS', '', 'Bb']]);
  });

  it('writes over the empty key the song leaves, not the one held now', () => {
    expect(writes(log, 1, '556', 'G')).toEqual([['SONGITEMID', '556', '555'], ['SONGKEYS', '', 'Bb']]);
  });

  it('writes the key again when it reads the same now as it did then', () => {
    expect(writes(log, 1, '556', 'Bb')).toEqual([['SONGITEMID', '556', '555'], ['SONGKEYS', '', 'Bb']]);
    expect(writes([entry(2, 0, 'SONGITEMID', '555', '556')], 1, '556', 'D')).toEqual([['SONGITEMID', '556', '555'], ['SONGKEYS', '', 'D']]);
  });

  it('writes no key where that version had none', () => {
    expect(writes([entry(2, 0, 'SONGITEMID', '555', '556'), entry(3, 0, 'SONGKEYS', '', 'D')], 1, '556', 'D')).toEqual([
      ['SONGITEMID', '556', '555'],
    ]);
  });

  it('writes no key when the version\'s key cannot be read, not the one held now', () => {
    const long = 'E'.repeat(STORED_VALUE_MAX);
    const unreadable = [entry(2, 0, 'SONGITEMID', '555', '556'), entry(2, 1, 'SONGKEYS', long, 'D')];
    expect(writes(unreadable, 1, '556', 'D')).toEqual([['SONGITEMID', '556', '555']]);
  });

  it('plans an older stored key as it was, without the restoring flag, and names it in words', () => {
    expect(planRestore([entry(2, 0, 'SONGKEYS', 'capo 2', 'E')], 1, now('555', 'E')).writes).toEqual([
      { channelId: base.channelId, itemId: ID, field: 'SONGKEYS', baseValue: 'E', value: 'capo 2' },
    ]);
    expect(fieldLabel('SONGKEYS', base)).toBe('Song key');
  });
});

describe('running the writes', () => {
  const write = (field: string): SaveFieldInput => ({ channelId: 1, itemId: ID, field, baseValue: '', value: 'x' });
  const failed = { status: 'failed', reason: 'rejected', error: 'No.' } as SaveFieldResult;
  const conflict = { status: 'conflict', itemId: ID, field: SONG_FIELD_KEY, theirs: '557', by: null } as SaveFieldResult;

  it.each([
    ['changed by someone else', conflict, { changed: 2, refused: 0 }],
    ['refused', failed, { changed: 0, refused: 2 }],
  ])('leaves the key when its song was %s', async (_label, answer, counted) => {
    const sent: string[] = [];
    const run = await runWrites([write(SONG_FIELD_KEY), write('SONGKEYS')], async ({ field }) => {
      sent.push(field);
      return answer;
    });
    expect(sent).toEqual([SONG_FIELD_KEY]);
    expect({ changed: run.changed.length, refused: run.refused.length }).toEqual(counted);
  });
});
