import 'server-only';

import { readableValue } from '@/lib/v3/apply/fit';
import { findDisallowedMarkup, MAX_DURATION_MINUTES, validateFieldValue } from '@/lib/v3/plan';
import type { ActivitySnapshot, PlanFieldKind } from '@/lib/v3/plan/types';
import { STORED_VALUE_MAX } from '@/v3/history/model';

/**
 * Whether writing over this value loses nothing history needs: a blank one has nothing to lose, and
 * any other has to be kept whole and be one a restore could save again.
 */
export function canPutBack(kind: PlanFieldKind, value: string): boolean {
  if (readableValue(kind, value) === 'Blank') return true;
  return value.length < STORED_VALUE_MAX && validateFieldValue(kind, value) === null;
}

/** Whether runRestoreActivity would take this deleted activity back: the checks it makes first. */
export function canRecreate({ title, durationMinutes, attributeValues }: ActivitySnapshot): boolean {
  return (
    validateFieldValue('title', title) === null &&
    durationMinutes >= 0 &&
    durationMinutes <= MAX_DURATION_MINUTES &&
    !Object.values(attributeValues).some((value) => findDisallowedMarkup(value))
  );
}

/** Names the request that recreates an activity an apply deleted; the row it makes keeps it. */
export function restoreKey(channelId: number, point: number, itemId: number): string {
  return `ap-${channelId}-${point}-${itemId}`;
}

function copyName({ ForeignKey }: { ForeignKey?: string | null }, channelId: number): { point: number; from: number } | null {
  const match = /:ap-(\d+)-(\d+)-(\d+)$/.exec(ForeignKey ?? '');
  return match && Number(match[1]) === channelId ? { point: Number(match[2]), from: Number(match[3]) } : null;
}

/** The activity that a row, whole or half made, was recreated from by a restore, or null. */
export function restoredFrom(row: { ForeignKey?: string | null }, channelId: number): number | null {
  return copyName(row, channelId)?.from ?? null;
}

/** The revision that kept the activity a row was recreated from, or null. */
export function restoredFromPoint(row: { ForeignKey?: string | null }, channelId: number): number | null {
  return copyName(row, channelId)?.point ?? null;
}
