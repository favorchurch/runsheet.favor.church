import type { FieldEntry, FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { heldValues } from '../historyVisit';
import { ACT, fixturePlan } from '../fixtures/data';

/* What a delete names as the row it is over, while a value written by Undo has not been saved. */

const plan = fixturePlan({ canEdit: true });
const sermon = plan.activities.find((row) => row.id === ACT.sermon)!;
const shows = (minutes: string) => ({ ...sermon, durationMinutes: Number(minutes), fields: { ...sermon.fields, DURATION: minutes } });
const held = (minutes: string, over: Partial<FieldEntry>) => {
  const entry: FieldEntry = { key: 'k', itemId: ACT.sermon, field: 'DURATION', value: '60', base: '50', loaded: '45', state: 'pending', ...over };
  const snapshot: FieldSyncSnapshot = { entries: new Map([[entry.key, entry]]), lastSavedAt: null, online: true };
  return heldValues(shows(minutes), snapshot, plan).fields.DURATION;
};

it.each([
  ['the last value stored, before the plan is read again', '45', {}, '50'],
  ['the last value stored, while a refused save waits for the reload', '45', { state: 'conflict', theirs: '77' }, '50'],
  ['what the plan shows after it was read again', '77', { state: 'conflict', theirs: '77' }, '77'],
  ['what the plan shows after a save that failed', '77', { state: 'failed' }, '77'],
  ['their value, also when it is the one first loaded', '45', { state: 'conflict', theirs: '45' }, '45'],
  ['a value just saved', '45', { state: 'saved', value: '60' }, '60'],
] as const)('is %s', (_what, minutes, over, expected) => {
  expect(held(minutes, over)).toBe(expected);
});
