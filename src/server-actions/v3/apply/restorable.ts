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
