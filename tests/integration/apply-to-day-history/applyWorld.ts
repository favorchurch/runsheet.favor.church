/**
 * Two services of one day on the in-memory Rock: 9AM as saved, and 4PM still holding what 9AM held
 * before. Ids: 9AM activities are 1 to 3, 4PM's are 101 to 104 (104 is the offering 9AM deleted).
 */
import type { ApplyChange } from '@/lib/v3/apply/types';
import { applyToTarget, readApplyTarget } from '@/server-actions/v3/apply';
import { fakeRock, seedRunsheets } from '@/server-actions/v3/plan/__fixtures__/fakeRock';

export const NINE = 42;
export const FOUR = 43;
const DAY = 'August 16, 2026';

export const AUDIO: ApplyChange = { id: 'audio', kind: 'field', itemId: 1, field: 'AUDIO', before: '<p>Mics on</p>', after: '<p>Mics off</p>' };
export const RENAME: ApplyChange = { id: 'rename', kind: 'field', itemId: 2, field: 'ACTIVITYTITLE', before: '<p>Worship</p>', after: '<p>Praise</p>' };
export const DELETE_OFFERING: ApplyChange = { id: 'offering', kind: 'delete', itemId: 4, title: '<p>Offering</p>', siblingKey: 'sib-4' };
export const DELETE_SERMON: ApplyChange = { id: 'sermon', kind: 'delete', itemId: 3, title: '<p>Sermon</p>' };

export function seedServices() {
  seedRunsheets();
  fakeRock.addChannel(NINE, `MNL Service // ${DAY} // 9AM`);
  fakeRock.addChannel(FOUR, `MNL Service // ${DAY} // 4PM`);
  fakeRock.setValue(1, 'AUDIO', '<p>Mics off</p>');
  fakeRock.setValue(2, 'ACTIVITYTITLE', '<p>Praise</p>');
  fakeRock.items.get(2)!.Title = 'Praise';
  fakeRock.addItem(FOUR, 101, 1, { ACTIVITYTITLE: '<p>Welcome</p>', DURATION: '5', AUDIO: '<p>Mics on</p>', SIBLINGKEY: 'sib-1' }, 'Welcome');
  fakeRock.addItem(FOUR, 102, 2, { ACTIVITYTITLE: '<p>Worship</p>', DURATION: '20' }, 'Worship');
  fakeRock.addItem(FOUR, 104, 3, { ACTIVITYTITLE: '<p>Offering</p>', DURATION: '4', SONGITEMID: '77', PLATFORM: 'Sam Giver', DESCRIPTION: '<p>Buckets</p>', SIBLINGKEY: 'sib-4' }, 'Offering');
  fakeRock.addItem(FOUR, 103, 4, { ACTIVITYTITLE: '<p>Sermon</p>', DURATION: '35' }, 'Sermon');
}

/** Removes activities from 9AM, so that an apply deletes their twins at 4PM. */
export function removeFromSource(...itemIds: number[]) {
  for (const id of itemIds) fakeRock.items.delete(id);
}

/** Applies every change that can be written to 4PM, as the sheet would. */
export async function applyToFour(changes: ApplyChange[]) {
  const read = await readApplyTarget({ sourceChannelId: NINE, targetChannelId: FOUR, changes });
  if (!read.success) throw new Error(read.error);
  const selected = read.fits.flatMap((fit) => ('seen' in fit ? [{ id: fit.id, targetItemId: fit.targetItemId, seen: fit.seen }] : []));
  const applied = await applyToTarget({ sourceChannelId: NINE, targetChannelId: FOUR, changes, selected });
  if (!applied.success) throw new Error(applied.error);
  return applied.outcomes;
}

export const titlesAtFour = () => fakeRock.channelItems(FOUR).map((item) => item.Title);
export const copiesAtFour = (title: string) => fakeRock.channelItems(FOUR).filter((item) => item.Title === title);
