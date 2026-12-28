/**
 * The prep start a person typed and has not saved, kept in this browser as every draft is (runsheet 542, M2):
 * per person and runsheet, for as long as a draft lives.
 */
import { DRAFT_MAX_AGE_MS } from '@/v3/draft/device/store';
import { siteStorage } from '@/v3/sync/unsavedStore';

export interface KeptPrep {
  /** As typed, on the clock shown. */
  typed: string;
  /** The start it was typed over, on the runsheet's own clock. */
  start: number;
  /** When it was typed (ISO). */
  at: string;
}

export const keptPrepKey = (personId: number, channelId: number) => `runsheet-prep:${personId}:${channelId}`;

export function keepPrep(key: string, kept: KeptPrep): void {
  try {
    siteStorage()?.setItem(key, JSON.stringify(kept));
  } catch {
    // Storage full or blocked: the sheet still holds it, and closing the tab warns.
  }
}

export function forgetPrep(key: string): void {
  try {
    siteStorage()?.removeItem(key);
  } catch {
    // Nothing to forget.
  }
}

export function loadPrep(key: string, now = Date.now()): KeptPrep | null {
  try {
    const kept = JSON.parse(siteStorage()?.getItem(key) ?? 'null') as Partial<KeptPrep> | null;
    if (typeof kept?.typed !== 'string' || typeof kept.start !== 'number' || typeof kept.at !== 'string') return null;
    if (now - Date.parse(kept.at) <= DRAFT_MAX_AGE_MS) return kept as KeptPrep;
    forgetPrep(key);
  } catch {
    // Not ours, or no storage.
  }
  return null;
}
