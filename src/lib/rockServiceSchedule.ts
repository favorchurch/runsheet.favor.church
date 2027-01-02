/**
 * Resolves a runsheet channel name to one Rock `Schedule` plus an occurrence date.
 *
 * Channel: `MNL Crowne // September 27, 2026 // 3PM`
 * Schedule: `MNL Crowne 3PM` (id 565)
 *
 * A channel resolves only when exactly one schedule matches. No match, several
 * matches, or a non-MNL campus all mean "unlinked", and the roster card falls
 * back to its free-text behaviour.
 */
import { isRockLinkedCampus } from './rockRosterRoles';
import {
  extractChannelDate,
  extractChannelTime,
  extractChannelTitleDisplay,
  parseTimeToSortSignature,
  splitTrailingMonthDay,
} from './runsheetDate';

export interface RockServiceCandidate {
  scheduleId: number;
  name: string;
}

export interface RockServiceOccurrence {
  scheduleId: number;
  /** `YYYY-MM-DD`, local to the campus. */
  isoDate: string;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function toIsoLocal(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

/** Splits `MNL Crowne // September 27, 2026 // 3PM` into its matchable parts. */
export function parseChannelOccurrence(
  channelName: string,
): { isoDate: string; prefix: string; timeSignature: string } | null {
  if (!isRockLinkedCampus(channelName)) return null;
  const date = extractChannelDate(channelName);
  if (!date || isNaN(date.getTime())) return null;
  const prefix = extractChannelTitleDisplay(channelName).trim();
  if (!prefix) return null;
  return {
    isoDate: toIsoLocal(date),
    prefix,
    timeSignature: parseTimeToSortSignature(extractChannelTime(channelName)),
  };
}

const DATE_SUFFIX = /\s*\((\d{4}-\d{2}-\d{2})\)\s*$/;

/**
 * One-off and shifted services carry their date in parentheses, e.g. the
 * schedule `MNL Metrotent 10AM (2026-12-06)` and the runsheet title
 * `MNL Metrotent (2026-12-06) // December 6, 2026 // 10AM`. The two put the
 * date in different places, so it is peeled off both sides and compared as a
 * date instead of being left in the text that has to match. A trailing MM/DD
 * is compared using the runsheet occurrence year.
 */
function splitDateSuffix(value: string, isoDate: string): { text: string; date: string | null } {
  const m = value.match(DATE_SUFFIX);
  if (!m) {
    const { text, monthDay } = splitTrailingMonthDay(value);
    return { text, date: monthDay ? `${isoDate.slice(0, 4)}-${monthDay}` : null };
  }
  return { text: value.slice(0, m.index).trim(), date: m[1] };
}

/**
 * Splits `MNL Podium 5:30PM` into `{ prefix: 'MNL Podium', timeSignature: '17:30:00' }`.
 * `date` is the date suffix of a one-off schedule, or null.
 */
function parseScheduleName(name: string, isoDate: string): {
  prefix: string;
  timeSignature: string;
  date: string | null;
  baseName: string;
} {
  const { text, date } = splitDateSuffix(name, isoDate);
  const m = text.match(/^(.*?)[\s|-]+(\d{1,2}(?::\d{2})?\s*(?:AM|PM))$/i);
  if (!m) return { prefix: text, timeSignature: '', date, baseName: text };
  return { prefix: m[1].trim(), timeSignature: parseTimeToSortSignature(m[2].trim()), date, baseName: text };
}

export function matchRockSchedule(
  channelName: string,
  services: RockServiceCandidate[],
): RockServiceOccurrence | null {
  const channel = parseChannelOccurrence(channelName);
  if (!channel) return null;

  const { text: channelPrefixText, date: channelDate } = splitDateSuffix(channel.prefix, channel.isoDate);
  // A date in the title that disagrees with the title's own date is a typo we
  // cannot resolve safely.
  if (channelDate && channelDate !== channel.isoDate) return null;
  const channelPrefix = normalize(channelPrefixText);
  // A dated schedule belongs to that one date only.
  const parsed = services
    .map((s) => ({ service: s, ...parseScheduleName(s.name, channel.isoDate) }))
    .filter((p) => !p.date || p.date === channel.isoDate);

  let matches = channel.timeSignature
    ? parsed.filter(
        (p) => normalize(p.prefix) === channelPrefix && p.timeSignature === channel.timeSignature,
      )
    : [];

  if (matches.length === 0) {
    // Time-less schedules such as `MNL Family Night`, whose whole name is the
    // channel's own prefix.
    matches = parsed.filter((p) => !p.timeSignature && normalize(p.baseName) === channelPrefix);
  }

  if (matches.length !== 1) return null;
  return { scheduleId: matches[0].service.scheduleId, isoDate: channel.isoDate };
}
