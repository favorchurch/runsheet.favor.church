/**
 * Identity, title formatting, and creator metadata for Global shared runsheets.
 *
 * One Global runsheet is uniquely identified by `(scheduleId, manilaDate)` where
 * `scheduleId` is a Rock schedule descending from category 644 (All Events -> Global)
 * and `manilaDate` is the occurrence date in Asia/Manila (`YYYY-MM-DD`).
 */
import { createHash } from 'crypto';
import { formatWordyDate } from '@/lib/growRunsheets';
import { extractRunsheetCampuses, isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import { extractChannelDate } from '@/lib/runsheetDate';
import { GLOBAL_EVENTS_CATEGORY_ID } from '@/lib/scheduleCategoryTree';
import { formatFavorTimeString, isValidIsoDate } from './time';
import type { GlobalSchedule } from './types';

export const GLOBAL_SCHEDULE_CATEGORY_ID = GLOBAL_EVENTS_CATEGORY_ID;

const CREATED_BY_PREFIX = 'Created by ';

/** Canonical occurrence key for a Global schedule + Manila date. */
export function globalOccurrenceKey(scheduleId: number, manilaDate: string): string {
  return `${scheduleId}:${manilaDate}`;
}

/**
 * Deterministic RFC 9562 v8 UUID for a Global runsheet channel, derived solely
 * from `(scheduleId, manilaDate)`. Two concurrent or repeated creates for the
 * same schedule and Manila date always target this exact Rock ContentChannel Guid.
 */
export function globalRunsheetGuid(scheduleId: number, manilaDate: string): string {
  if (!Number.isSafeInteger(scheduleId) || scheduleId <= 0) {
    throw new Error('Invalid Global schedule id.');
  }
  if (!isValidIsoDate(manilaDate)) {
    throw new Error('Invalid Global occurrence date.');
  }

  const key = JSON.stringify(['runsheet-global-event-v1', scheduleId, manilaDate]);
  const bytes = createHash('sha256').update(key, 'utf8').digest().subarray(0, 16);
  // RFC 9562 version 8 marks this as an application-defined name-based UUID.
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Normalizes a Global schedule name into a runsheet title prefix starting with `Global` or `GLB`. */
export function globalTitlePrefix(scheduleName: string): string {
  const cleaned = scheduleName.replace(/\/{2,}/g, '/').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Global Event';
  return /^(?:global|glb)\b/i.test(cleaned) ? cleaned : `Global ${cleaned}`;
}

/**
 * Builds the canonical Rock ContentChannel title for a Global runsheet:
 * `Global <EventName> // <Month D, YYYY> // <FavorTime>` (anchored to Asia/Manila).
 */
export function buildGlobalRunsheetTitle(
  scheduleName: string,
  manilaDate: string,
  manilaTime: string,
): string {
  if (!isValidIsoDate(manilaDate)) {
    throw new Error('Invalid Global occurrence date.');
  }
  const prefix = globalTitlePrefix(scheduleName);
  if (extractRunsheetCampuses(prefix).length > 0) {
    throw new Error('Global schedule name must not contain a campus code.');
  }
  const formattedTime = formatFavorTimeString(manilaTime) || '6PM';
  return `${prefix} // ${formatWordyDate(manilaDate)} // ${formattedTime}`;
}

/** Stores the creator's display name in Rock ContentChannel.Description. */
export function buildGlobalChannelDescription(creatorName: string): string {
  const trimmed = creatorName.replace(/[\r\n]+/g, ' ').trim();
  return trimmed ? `${CREATED_BY_PREFIX}${trimmed}` : '';
}

/** Reads the creator's display name back from Rock ContentChannel.Description, if present. */
export function parseGlobalChannelCreator(description: string | null | undefined): string | null {
  if (!description) return null;
  const firstLine = description.split(/\r?\n/)[0]?.trim() || '';
  const m = /^Created by\s+(.+)$/i.exec(firstLine);
  return m ? m[1].trim() || null : null;
}

function toIsoLocal(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

const normalizePrefix = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLowerCase().replace(/^(?:global|glb)\b/, 'global');

/**
 * Fallback matcher when a Global runsheet channel does not carry our deterministic
 * Guid: matches the title prefix and date unambiguously against known Global schedules.
 */
export function matchGlobalRunsheetTitle(
  title: string,
  schedules: readonly Pick<GlobalSchedule, 'id' | 'name'>[],
): { scheduleId: number; date: string } | null {
  if (!isGlobalRunsheetTitle(title)) return null;
  const parts = title.split('//').map((p) => p.trim());
  if (parts.length < 2) return null;
  const date = extractChannelDate(parts[1]);
  if (!date) return null;

  const prefix = normalizePrefix(parts[0]);
  const matches = schedules.filter((s) => normalizePrefix(globalTitlePrefix(s.name)) === prefix);
  if (matches.length !== 1) return null;
  return { scheduleId: matches[0].id, date: toIsoLocal(date) };
}
