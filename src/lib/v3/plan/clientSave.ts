'use client';

import { sanitizeRichText } from '@/lib/sanitizeRichText';
import { canonicalFieldKey, resolveFieldKind } from './fields';
import type { PlanFieldKind, SaveFieldInput, ServicePlan } from './types';

/**
 * Runs a rich-text value through the app's `sanitizeRichText` before it is sent to saveField.
 * Other kinds (durations, song ids, people) are plain values and pass through unchanged.
 * Throws outside the browser, where sanitizeRichText cannot run.
 */
export function sanitizeFieldValueForSave(kind: PlanFieldKind, value: string): string {
  if (kind !== 'title' && kind !== 'richText') return value;
  const clean = sanitizeRichText(value);
  if (clean === null) throw new Error('Rich text can only be prepared for saving in the browser.');
  return clean;
}

/** Sanitises a saveField input against the plan's columns. Unknown fields pass through for the server to reject. */
export function prepareSaveFieldInput(plan: Pick<ServicePlan, 'columns'>, input: SaveFieldInput): SaveFieldInput {
  const kind = resolveFieldKind(canonicalFieldKey(input.field), plan.columns);
  return kind ? { ...input, value: sanitizeFieldValueForSave(kind, input.value) } : input;
}
