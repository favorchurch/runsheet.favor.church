'use server';

import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { acquireFieldLock, type FieldLock } from '@/lib/v3/fieldLock';
import { classicSaveLockCells } from '@/lib/v3/plan/classicSaveLocks';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import type { BulkSaveResult, DynamicAttributeColumn, RunsheetColumnMetadata, RunsheetItemRow } from '@/types/Runsheet';

const BUSY_MESSAGE = 'Someone is saving the same cell right now. Please try again in a moment.';
const RENEW_EVERY_MS = 10000;

/**
 * The classic table editor's save. It writes the same cells as rockBulkSaveRunsheetItems, but holds
 * the V3 per-cell lock on each existing cell it changes, so a V3 field save and a classic save of
 * one cell take turns instead of overwriting each other (#253). Both editors keep writing.
 */
export async function rockSaveRunsheetItemsFromTable(
  channelId: number,
  items: RunsheetItemRow[],
  deletedItemIds: (number | string)[],
  columns?: DynamicAttributeColumn[],
  subtitle?: string,
  startTime?: string,
  columnMetadata?: RunsheetColumnMetadata,
): Promise<BulkSaveResult> {
  const refused = callerRefusal({ method: 'PUT', path: '/ContentChannelItems' });
  if (refused) return { success: false, error: refused };
  const held: FieldLock[] = [];
  const releaseAll = async () => {
    await Promise.allSettled(held.map((release) => release()));
  };
  try {
    for (const cell of classicSaveLockCells(items, (columns ?? []).map((column) => column.key))) {
      const lock = await acquireFieldLock(channelId, cell.itemId, cell.field);
      if (!lock) return { success: false, error: BUSY_MESSAGE };
      held.push(lock);
    }
    let renewedAt = Date.now();
    const checkLease = async () => {
      if (held.length === 0 || Date.now() - renewedAt < RENEW_EVERY_MS) return;
      const renewed = await Promise.all(held.map((lock) => lock.renew()));
      if (renewed.includes(false)) throw new Error('Lost a cell lock during the save.');
      renewedAt = Date.now();
    };
    return await rockBulkSaveRunsheetItems(channelId, items, deletedItemIds, columns, subtitle, startTime, columnMetadata, checkLease);
  } catch (error) {
    if (error instanceof CallerRefused) return { success: false, error: error.message };
    throw error;
  } finally {
    await releaseAll();
  }
}
