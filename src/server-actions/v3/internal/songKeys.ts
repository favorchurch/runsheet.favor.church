import 'server-only';

import { rockGet, rockPatch } from '@/server-actions/internal/rockFetch';

/** The song a stored value names: 0 for none, and for music with no song picked. */
export const songNumber = (value: string | null | undefined) => (Number(value) > 0 ? Number(value) : 0);

/**
 * After a song change Rock did not take: the key cleared for it goes back, but only while Rock still
 * holds the song it belongs to, and no key but none or the one this save sent. It runs also when the
 * save has lost its lock or its time, which is one way the song is not stored: the read is the check.
 */
export async function putSongKeyBack({
  itemId,
  songAttributeId,
  keyAttributeId,
  song,
  key,
  sent = '',
}: {
  itemId: number;
  songAttributeId: number;
  keyAttributeId: number;
  song: string;
  key: string;
  sent?: string;
}): Promise<void> {
  const rows = (await rockGet(
    '/AttributeValues',
    { $filter: `EntityId eq ${itemId} and (AttributeId eq ${songAttributeId} or AttributeId eq ${keyAttributeId})`, $select: 'Id,AttributeId,Value' },
    true,
  )) as Array<{ Id?: number; AttributeId?: number; Value?: string | null }> | null;
  const held = (attributeId: number) => rows?.find((row) => row.AttributeId === attributeId);
  const keyRow = held(keyAttributeId);
  if (!keyRow?.Id || songNumber(held(songAttributeId)?.Value) !== songNumber(song)) return;
  if (keyRow.Value && keyRow.Value !== sent) return;
  await rockPatch(`/AttributeValues/${keyRow.Id}`, { Value: key });
}
