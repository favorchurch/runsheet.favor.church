import type { PlanActivity } from '@/lib/v3/plan/types';
import { SONG_FIELD_KEY } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { cellValue, fieldName, loadedCellValue, readsAsOneOf } from '../fieldCells';
import { fieldKey, type FieldEntry, type FieldSyncSnapshot } from '../fieldSync';
import { applyLocalEdits } from '../overlay';

function row(overrides: Partial<PlanActivity> = {}): PlanActivity {
  return {
    id: 10,
    order: 1,
    title: '<p>Evening Worship</p>',
    titleText: 'Evening Worship',
    durationMinutes: 5,
    plannedStartMinutes: 540,
    plannedEndMinutes: 545,
    songItemId: 555,
    songKeys: 'Bb-B',
    detail: '',
    people: [],
    teamNotes: [],
    fields: {
      ACTIVITYTITLE: '<p>Evening Worship</p>',
      DURATION: '5',
      SONGITEMID: '555',
      SONGKEYS: 'Bb-B',
    },
    ...overrides,
  };
}

function entry(itemId: number, field: string, value: string, loaded: string, state: FieldEntry['state'] = 'pending'): FieldEntry {
  return { key: fieldKey(itemId, field), itemId, field, value, loaded, base: loaded, state };
}

function snap(entries: FieldEntry[]): FieldSyncSnapshot {
  return { entries: new Map(entries.map((e) => [e.key, e])), lastSavedAt: null, online: true };
}

describe('sync overlay and field cells for SONGKEYS', () => {
  it('updates the shown key when SONGKEYS is set without reload', () => {
    const plan = { serviceStartMinutes: 540, columns: [] };
    const [next] = applyLocalEdits([row()], snap([entry(10, SONG_KEYS_FIELD_KEY, 'D-E', 'Bb-B')]), plan);
    expect(next.songKeys).toBe('D-E');
    expect(next.fields.SONGKEYS).toBe('D-E');
  });

  it('clears the shown key when the song changes, without reload', () => {
    const plan = { serviceStartMinutes: 540, columns: [] };
    const [next] = applyLocalEdits([row()], snap([entry(10, SONG_FIELD_KEY, '556', '555')]), plan);
    expect(next.songItemId).toBe(556);
    expect(next.songKeys).toBeUndefined();
    expect(next.fields.SONGKEYS).toBe('');
  });

  it('keeps the shown key when choosing the same song again', () => {
    const plan = { serviceStartMinutes: 540, columns: [] };
    const [next] = applyLocalEdits([row()], snap([entry(10, SONG_FIELD_KEY, '555', '555')]), plan);
    expect(next.songItemId).toBe(555);
    expect(next.songKeys).toBe('Bb-B');
    expect(next.fields.SONGKEYS).toBe('Bb-B');
  });

  it('applies a key set right after a song change over the cleared base', () => {
    const plan = { serviceStartMinutes: 540, columns: [] };
    const snapshot = snap([
      entry(10, SONG_KEYS_FIELD_KEY, 'E', ''),
      entry(10, SONG_FIELD_KEY, '556', '555', 'saved'),
    ]);
    const [next] = applyLocalEdits([row()], snapshot, plan);
    expect(next.songItemId).toBe(556);
    expect(next.songKeys).toBe('E');

    const songOnly = { snapshot: snap([entry(10, SONG_FIELD_KEY, '556', '555', 'saved')]), columns: [] };
    expect(loadedCellValue(row(), SONG_KEYS_FIELD_KEY, songOnly)).toBe('');
    expect(cellValue(row(), SONG_KEYS_FIELD_KEY, songOnly)).toBe('');
    expect(cellValue(row(), SONG_KEYS_FIELD_KEY, { snapshot, columns: [] })).toBe('E');
  });

  it('keeps the reloaded row key when a saved SONG_FIELD_KEY entry is stale after reload', () => {
    const reloaded = row({ songItemId: 556, songKeys: 'G', fields: { ACTIVITYTITLE: '<p>Evening Worship</p>', DURATION: '5', SONGITEMID: '556', SONGKEYS: 'G' } });
    const staleSource = { snapshot: snap([entry(10, SONG_FIELD_KEY, '556', '555', 'saved')]), columns: [] };
    expect(loadedCellValue(reloaded, SONG_KEYS_FIELD_KEY, staleSource)).toBe('G');
    expect(cellValue(reloaded, SONG_KEYS_FIELD_KEY, staleSource)).toBe('G');
  });

  it('clears the shown key when the song is removed ("") or marked unpicked ("0")', () => {
    const plan = { serviceStartMinutes: 540, columns: [] };
    const [removed] = applyLocalEdits([row()], snap([entry(10, SONG_FIELD_KEY, '', '555')]), plan);
    expect(removed.songItemId).toBeNull();
    expect(removed.songKeys).toBeUndefined();
    expect(removed.fields.SONGKEYS).toBe('');

    const [unpicked] = applyLocalEdits([row()], snap([entry(10, SONG_FIELD_KEY, '0', '555')]), plan);
    expect(unpicked.songItemId).toBeNull();
    expect(unpicked.unpickedMusic).toBe(true);
    expect(unpicked.songKeys).toBeUndefined();
    expect(unpicked.fields.SONGKEYS).toBe('');
  });

  it('names SONGKEYS "Song key", never SONGKEYS', () => {
    expect(fieldName([], SONG_KEYS_FIELD_KEY)).toBe('Song key');
  });

  it('compares SONGKEYS in readsAsOneOf', () => {
    const base = row();
    const changed = row({ songKeys: 'G', fields: { ...base.fields, SONGKEYS: 'G' } });
    expect(readsAsOneOf(changed, [base], { snapshot: snap([]), columns: [] })).toBe(false);
    expect(readsAsOneOf(base, [base], { snapshot: snap([]), columns: [] })).toBe(true);
  });
});
