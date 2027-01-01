/**
 * Fill token on a Global runsheet channel.
 *
 * A template create publishes the channel with a positive `ForeignId` token and clears it once
 * every seed row is saved. While the token is set the sheet is partially seeded: it must not be
 * listed or opened. A crashed seed leaves the token behind, so it counts as stale after
 * `GLOBAL_FILL_TOKEN_STALE_MS` and the next create may roll the channel back and start over.
 */

export const GLOBAL_FILL_TOKEN_STALE_MS = 5 * 60 * 1000;

export interface FillTokenChannel {
  ForeignId?: number | string | null;
  CreatedDateTime?: string | null;
  ModifiedDateTime?: string | null;
}

export function hasActiveFillToken(row: Pick<FillTokenChannel, 'ForeignId'>): boolean {
  if (row.ForeignId == null || row.ForeignId === '') return false;
  const parsed = Number(row.ForeignId);
  return Number.isSafeInteger(parsed) && parsed > 0;
}

/** Rock returns org-local (Asia/Manila, permanently UTC+8) timestamps with no zone suffix. */
export function parseRockTimestamp(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  const ms = new Date(hasZone ? text : `${text}+08:00`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * True when the channel has an active fill token last touched more than the stale window ago.
 * With no readable timestamp the token is treated as fresh, so an in-progress seed is never
 * rolled back by guesswork.
 */
export function isStaleFillToken(
  row: FillTokenChannel,
  nowMs: number = Date.now(),
  staleMs: number = GLOBAL_FILL_TOKEN_STALE_MS,
): boolean {
  if (!hasActiveFillToken(row)) return false;
  const stamps = [row.ModifiedDateTime, row.CreatedDateTime]
    .map(parseRockTimestamp)
    .filter((ms): ms is number => ms !== null);
  if (stamps.length === 0) return false;
  return nowMs - Math.max(...stamps) > staleMs;
}
