/**
 * Pure domain rules for non-Sunday and Sunday event runsheets:
 * canonical session title construction, event grouping, duplicate-session
 * detection, and search ranking across Runsheet channels and Rock occurrences.
 *
 * All date and time arithmetic is strictly campus-local (MNL Asia/Manila,
 * BNE Australia/Brisbane, SEL Asia/Seoul) with no conversion through the
 * server's local timezone.
 */

import { formatWordyDate } from './growRunsheets';
import {
  extractRunsheetCampus,
  extractRunsheetCampuses,
  RUNSHEET_CAMPUS_CODES,
  type RunsheetCampusCode,
} from './runsheetCampus';
import {
  extractChannelTime,
  extractChannelTitleDisplay,
  parseTimeToSortSignature,
} from './runsheetDate';
import { readCampusClock } from './runsheetLiveProgress';

export const CAMPUS_TIME_ZONES: Readonly<Record<RunsheetCampusCode, string>> = {
  MNL: 'Asia/Manila',
  BNE: 'Australia/Brisbane',
  SEL: 'Asia/Seoul',
};

const MONTHS: Readonly<Record<string, number>> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const ISO_INSTANT_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;
const LEADING_CAMPUS_CODE_PATTERN = /^(MNL|BNE|SEL)(?:\b[\s|\-:]*)(.*)$/i;
const TRAILING_DATE_SUFFIX_PATTERN = /\s*\((\d{4}-\d{2}-\d{2})\)\s*$/;
const TRAILING_SCHEDULE_TIME_PATTERN = /^(.*?)[\s|\-]+(\d{1,2}(?::\d{2})?\s*(?:AM|PM))$/i;

export interface ChannelLike {
  id: number;
  name: string;
  time?: string;
}

export interface BuildEventSessionTitleInput {
  campus: RunsheetCampusCode;
  title: string;
  date: string | Date;
  time: string;
  venue?: string;
}

export interface RunsheetEventSession {
  channelId: number;
  name: string;
  time: string;
  normalizedTime: string;
  timeSignature: string;
}

export interface RunsheetEventGroup {
  key: string;
  campus: RunsheetCampusCode;
  /** Campus-local ISO date `YYYY-MM-DD`. */
  date: string;
  title: string;
  normalizedTitle: string;
  sessions: RunsheetEventSession[];
}

export interface RockEventOccurrenceInput {
  scheduleId: number;
  name: string;
  date: string | Date;
  time?: string;
  campus?: RunsheetCampusCode | null;
  venue?: string | null;
}

export type EventMatchSource = 'runsheet' | 'rock';

export interface EventMatchSession {
  time: string;
  normalizedTime: string;
  timeSignature: string;
  hasRunsheet: boolean;
  channelId?: number;
  channelName?: string;
  scheduleId?: number;
}

export interface EventMatch {
  key: string;
  source: EventMatchSource;
  campus: RunsheetCampusCode;
  date: string;
  title: string;
  normalizedTitle: string;
  venue: string | null;
  score: number;
  titleScore: number;
  dateScore: number;
  dateDistanceDays: number | null;
  sessions: EventMatchSession[];
}

export interface FindEventMatchesInput {
  campus: RunsheetCampusCode;
  query: string;
  date?: string | Date;
  referenceDate?: Date;
  runsheetChannels: ChannelLike[];
  rockOccurrences?: RockEventOccurrenceInput[];
  limit?: number;
}

export interface SessionTargetInput {
  campus: RunsheetCampusCode;
  title: string;
  date: string | Date;
  time: string;
  venue?: string;
}

export type SessionDescriptor =
  | string
  | { id?: number; name: string; time?: string }
  | SessionTargetInput;

/** Returns the IANA timezone for a campus code. */
export function getCampusTimeZone(campus: RunsheetCampusCode): string {
  return CAMPUS_TIME_ZONES[campus];
}

/** Returns today's `YYYY-MM-DD` date in the given campus's local timezone. */
export function getCampusTodayIso(campus: RunsheetCampusCode, now: Date = new Date()): string {
  return readCampusClock(now, getCampusTimeZone(campus)).dateKey;
}

function isCampusCode(value: string): value is RunsheetCampusCode {
  return (RUNSHEET_CAMPUS_CODES as readonly string[]).includes(value);
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function formatIsoDateParts(year: number, month: number, day: number): string | null {
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Parses a date string or `Date` instant into a campus-local `YYYY-MM-DD`
 * string without converting through the server timezone.
 */
export function parseCampusLocalIsoDate(
  input: string | Date,
  campus: RunsheetCampusCode,
  referenceDate: Date = new Date(),
): string | null {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return readCampusClock(input, getCampusTimeZone(campus)).dateKey;
  }

  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  const instantMatch = trimmed.match(ISO_INSTANT_PATTERN);
  if (instantMatch) {
    if (
      !isValidCalendarDate(
        parseInt(instantMatch[1], 10),
        parseInt(instantMatch[2], 10),
        parseInt(instantMatch[3], 10),
      )
    ) {
      return null;
    }
    const instant = new Date(trimmed);
    if (Number.isNaN(instant.getTime())) return null;
    return readCampusClock(instant, getCampusTimeZone(campus)).dateKey;
  }

  const wordy = trimmed.match(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+(\d{1,2}),?\s+(\d{4})\b/i,
  );
  if (wordy) {
    const month = MONTHS[wordy[1].toLowerCase()];
    const day = parseInt(wordy[2], 10);
    const year = parseInt(wordy[3], 10);
    return formatIsoDateParts(year, month, day);
  }

  const mdyyyy = trimmed.match(/(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/);
  if (mdyyyy) {
    return formatIsoDateParts(
      parseInt(mdyyyy[3], 10),
      parseInt(mdyyyy[1], 10),
      parseInt(mdyyyy[2], 10),
    );
  }

  const iso = trimmed.match(/(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/);
  if (iso) {
    return formatIsoDateParts(
      parseInt(iso[1], 10),
      parseInt(iso[2], 10),
      parseInt(iso[3], 10),
    );
  }

  const md = trimmed.match(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/);
  if (md) {
    const campusYear = parseInt(getCampusTodayIso(campus, referenceDate).slice(0, 4), 10);
    return formatIsoDateParts(campusYear, parseInt(md[1], 10), parseInt(md[2], 10));
  }

  return null;
}

/** Calendar-day distance `|a - b|` between two `YYYY-MM-DD` strings via UTC arithmetic. */
function diffIsoDays(a: string, b: string): number | null {
  const pa = a.split('-').map(Number);
  const pb = b.split('-').map(Number);
  if (pa.length !== 3 || pb.length !== 3) return null;
  if (!isValidCalendarDate(pa[0], pa[1], pa[2]) || !isValidCalendarDate(pb[0], pb[1], pb[2])) {
    return null;
  }
  const msA = Date.UTC(pa[0], pa[1] - 1, pa[2]);
  const msB = Date.UTC(pb[0], pb[1] - 1, pb[2]);
  return Math.abs(Math.round((msA - msB) / 86400000));
}

/**
 * Validates and normalizes a clock time string into `"HH:MM:SS"` (24-hour)
 * and canonical compact display form (e.g. `"11AM"`, `"11:30AM"`, `"4PM"`).
 * Rejects bare `"AM"`/`"PM"` and out-of-range clock values.
 */
export function normalizeSessionTime(
  timeStr: string,
): { signature: string; compact: string } | null {
  const trimmed = (timeStr || '').trim();
  if (!trimmed) return null;

  const m12 = trimmed.match(/^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(AM|PM)$/i);
  if (m12) {
    const rawHour = parseInt(m12[1], 10);
    const minutes = parseInt(m12[2] || '0', 10);
    const seconds = parseInt(m12[3] || '0', 10);
    const period = m12[4].toUpperCase();
    if (rawHour < 1 || rawHour > 12 || minutes < 0 || minutes >= 60 || seconds < 0 || seconds >= 60) {
      return null;
    }
    let hours24 = rawHour;
    if (period === 'PM' && hours24 < 12) hours24 += 12;
    if (period === 'AM' && hours24 === 12) hours24 = 0;
    return formatCanonicalTime(hours24, minutes, seconds);
  }

  const m24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m24) {
    const hours24 = parseInt(m24[1], 10);
    const minutes = parseInt(m24[2], 10);
    const seconds = parseInt(m24[3] || '0', 10);
    if (hours24 < 0 || hours24 >= 24 || minutes < 0 || minutes >= 60 || seconds < 0 || seconds >= 60) {
      return null;
    }
    return formatCanonicalTime(hours24, minutes, seconds);
  }

  return null;
}

function formatCanonicalTime(
  hours24: number,
  minutes: number,
  seconds: number,
): { signature: string; compact: string } {
  const signature = `${String(hours24).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hour12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const compact =
    seconds > 0
      ? `${hour12}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}${period}`
      : minutes > 0
        ? `${hour12}:${String(minutes).padStart(2, '0')}${period}`
        : `${hour12}${period}`;
  return { signature, compact };
}

function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function stripLeadingCampusCode(value: string, campus?: RunsheetCampusCode): string {
  const m = value.match(LEADING_CAMPUS_CODE_PATTERN);
  if (!m) return value;
  const matchedCampus = m[1].toUpperCase();
  if (campus && matchedCampus !== campus) return value;
  return m[2].trim();
}

function stripTrailingDateSuffix(value: string): { text: string; dateSuffix: string | null } {
  const m = value.match(TRAILING_DATE_SUFFIX_PATTERN);
  if (!m) return { text: value.trim(), dateSuffix: null };
  return { text: value.slice(0, m.index).trim(), dateSuffix: m[1] };
}

function tokenizeNormalized(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Parses the date segment of a runsheet channel name (segment 2 of `//` when
 * segmented, else the whole name) so dates embedded in the title prefix
 * never shadow the channel's actual date segment.
 */
function parseChannelDateIso(
  channelName: string,
  campus: RunsheetCampusCode,
  referenceDate: Date = new Date(),
): string | null {
  const parts = (channelName || '').split('//').map((p) => p.trim());
  const dateSource = parts.length >= 2 ? parts[1] : parts[0];
  return parseCampusLocalIsoDate(dateSource, campus, referenceDate);
}

/**
 * Normalizes an event title or prefix for grouping and duplicate matching:
 * ignores case, punctuation, whitespace, leading campus code, and trailing
 * `(YYYY-MM-DD)` schedule date suffixes.
 */
export function normalizeEventTitle(rawTitle: string, campus?: RunsheetCampusCode): string {
  const segment = extractChannelTitleDisplay(rawTitle || '');
  const { text } = stripTrailingDateSuffix(segment);
  const withoutCampus = stripLeadingCampusCode(collapseWhitespace(text), campus);
  return tokenizeNormalized(withoutCampus).join(' ');
}

function composeEventPrefix(
  campus: RunsheetCampusCode,
  rawTitle: string,
  rawVenue?: string,
): string {
  if (!isCampusCode(campus)) {
    throw new Error(`Invalid campus "${campus}". Expected one of: ${RUNSHEET_CAMPUS_CODES.join(', ')}.`);
  }

  const cleanTitle = collapseWhitespace(rawTitle || '');
  if (!cleanTitle) {
    throw new Error('Event title is required.');
  }
  if (cleanTitle.includes('//')) {
    throw new Error('Event title cannot contain "//".');
  }

  const titleCampuses = extractRunsheetCampuses(cleanTitle);
  if (titleCampuses.some((c) => c !== campus)) {
    throw new Error(
      `Event title "${cleanTitle}" carries another campus marker (${titleCampuses.join(', ')}); expected ${campus}.`,
    );
  }

  let prefix: string;
  if (titleCampuses.length === 0) {
    prefix = `${campus} ${cleanTitle}`;
  } else {
    const leadMatch = cleanTitle.match(LEADING_CAMPUS_CODE_PATTERN);
    if (leadMatch) {
      const rest = leadMatch[2].replace(/^[\s|\-:]+/, '').trim();
      if (!rest) {
        throw new Error('Event title cannot consist only of a campus code.');
      }
      prefix = `${campus} ${rest}`;
    } else {
      prefix = cleanTitle;
    }
  }

  if (tokenizeNormalized(stripLeadingCampusCode(prefix, campus)).length === 0) {
    throw new Error('Event title must include non-punctuation characters beyond the campus code.');
  }

  const cleanVenue = collapseWhitespace(rawVenue || '');
  if (cleanVenue) {
    if (cleanVenue.includes('//')) {
      throw new Error('Event venue cannot contain "//".');
    }
    const venueCampuses = extractRunsheetCampuses(cleanVenue);
    if (venueCampuses.some((c) => c !== campus)) {
      throw new Error(
        `Event venue "${cleanVenue}" carries another campus marker (${venueCampuses.join(', ')}); expected ${campus}.`,
      );
    }
    const venueCore = collapseWhitespace(stripLeadingCampusCode(cleanVenue, campus));
    const prefixTokens = tokenizeNormalized(prefix);
    const venueTokens = tokenizeNormalized(venueCore);
    const alreadyInPrefix =
      venueTokens.length > 0 &&
      ` ${prefixTokens.join(' ')} `.includes(` ${venueTokens.join(' ')} `);
    if (venueCore && !alreadyInPrefix) {
      prefix = `${prefix} - ${venueCore}`;
    }
  }

  return prefix;
}

/**
 * Builds a canonical runsheet session title in the existing
 * `"<CAMPUS> <Title> // Month D, YYYY // 11AM"` format.
 *
 * Rejects titles or venues carrying another campus marker, empty titles,
 * invalid calendar dates, or invalid clock times.
 */
export function buildEventSessionTitle(input: BuildEventSessionTitleInput): string {
  const prefix = composeEventPrefix(input.campus, input.title, input.venue);
  const isoDate = parseCampusLocalIsoDate(input.date, input.campus);
  if (!isoDate) {
    throw new Error(`Invalid event date for ${input.campus}.`);
  }

  const normalizedTime = normalizeSessionTime(input.time);
  if (!normalizedTime) {
    throw new Error(`Invalid session time "${input.time}".`);
  }

  const title = `${prefix} // ${formatWordyDate(isoDate)} // ${normalizedTime.compact}`;
  const campuses = extractRunsheetCampuses(title);
  if (campuses.length !== 1 || campuses[0] !== input.campus) {
    throw new Error(`Built title "${title}" must resolve exclusively to ${input.campus}.`);
  }

  return title;
}

function resolveTimeFields(rawTime: string): {
  rawTime: string;
  normalizedTime: string;
  timeSignature: string;
} {
  const trimmed = rawTime.trim();
  const parsedTime = normalizeSessionTime(trimmed);
  return {
    rawTime: trimmed,
    normalizedTime: parsedTime?.compact || trimmed,
    timeSignature: parsedTime?.signature || parseTimeToSortSignature(trimmed),
  };
}

function compareSessionsByTime(sigA: string, idA: number, sigB: string, idB: number): number {
  const cmp = (sigA || '99:99:99').localeCompare(sigB || '99:99:99');
  return cmp !== 0 ? cmp : idA - idB;
}

/**
 * Groups runsheet channels by `(campus, campus-local date, normalizedTitle)`
 * with each group's sessions sorted chronologically by time (tie-broken by id).
 * Channels with missing/ambiguous campus or unparseable dates are excluded.
 */
export function groupRunsheetEvents(
  channels: ChannelLike[],
  referenceDate: Date = new Date(),
): RunsheetEventGroup[] {
  const groups = new Map<string, RunsheetEventGroup>();

  for (const channel of channels || []) {
    if (!channel || typeof channel.name !== 'string') continue;
    const campus = extractRunsheetCampus(channel.name);
    if (!campus) continue;

    const date = parseChannelDateIso(channel.name, campus, referenceDate);
    if (!date) continue;

    const displayTitle = collapseWhitespace(extractChannelTitleDisplay(channel.name));
    const normalizedTitle = normalizeEventTitle(displayTitle, campus);
    if (!normalizedTitle) continue;

    const { rawTime, normalizedTime, timeSignature } = resolveTimeFields(
      channel.time?.trim() || extractChannelTime(channel.name),
    );

    const key = `${campus}:${date}:${normalizedTitle}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        campus,
        date,
        title: displayTitle,
        normalizedTitle,
        sessions: [],
      };
      groups.set(key, group);
    }

    group.sessions.push({
      channelId: channel.id,
      name: channel.name,
      time: rawTime,
      normalizedTime,
      timeSignature,
    });
  }

  const result = [...groups.values()];
  for (const group of result) {
    group.sessions.sort((a, b) =>
      compareSessionsByTime(a.timeSignature, a.channelId, b.timeSignature, b.channelId),
    );
  }

  result.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const timeA = a.sessions[0]?.timeSignature || '99:99:99';
    const timeB = b.sessions[0]?.timeSignature || '99:99:99';
    const timeCmp = timeA.localeCompare(timeB);
    if (timeCmp !== 0) return timeCmp;
    return a.normalizedTitle.localeCompare(b.normalizedTitle);
  });

  return result;
}

interface ParsedSessionIdentity {
  campus: RunsheetCampusCode;
  date: string;
  normalizedTitle: string;
  timeSignature: string;
}

function isChannelDescriptor(
  value: SessionDescriptor,
): value is { id?: number; name: string; time?: string } {
  return typeof value === 'object' && value !== null && 'name' in value;
}

function parseSessionIdentity(
  descriptor: SessionDescriptor,
  referenceDate: Date = new Date(),
): ParsedSessionIdentity | null {
  if (!descriptor) return null;

  if (typeof descriptor === 'string' || isChannelDescriptor(descriptor)) {
    const name = typeof descriptor === 'string' ? descriptor : descriptor.name;
    if (typeof name !== 'string') return null;
    const campus = extractRunsheetCampus(name);
    if (!campus) return null;

    const date = parseChannelDateIso(name, campus, referenceDate);
    if (!date) return null;

    const normalizedTitle = normalizeEventTitle(name, campus);
    if (!normalizedTitle) return null;

    const rawTime =
      typeof descriptor === 'string'
        ? extractChannelTime(name)
        : (descriptor.time?.trim() || extractChannelTime(name));
    const parsedTime = normalizeSessionTime(rawTime);
    if (!parsedTime) return null;

    return {
      campus,
      date,
      normalizedTitle,
      timeSignature: parsedTime.signature,
    };
  }

  if (typeof descriptor !== 'object') return null;
  if (!isCampusCode(descriptor.campus)) return null;
  let prefix: string;
  try {
    prefix = composeEventPrefix(descriptor.campus, descriptor.title, descriptor.venue);
  } catch {
    return null;
  }

  const date = parseCampusLocalIsoDate(descriptor.date, descriptor.campus, referenceDate);
  if (!date) return null;

  const normalizedTitle = normalizeEventTitle(prefix, descriptor.campus);
  if (!normalizedTitle) return null;

  const parsedTime = normalizeSessionTime(descriptor.time);
  if (!parsedTime) return null;

  return {
    campus: descriptor.campus,
    date,
    normalizedTitle,
    timeSignature: parsedTime.signature,
  };
}

/**
 * Returns the first existing channel matching the candidate session's campus,
 * normalized title, campus-local date, and canonical clock time, or null.
 */
export function findDuplicateSession<T extends SessionDescriptor>(
  candidate: SessionDescriptor,
  existing: T | T[],
  referenceDate: Date = new Date(),
): T | null {
  const target = parseSessionIdentity(candidate, referenceDate);
  if (!target) return null;

  const items = Array.isArray(existing) ? existing : [existing];
  for (const item of items) {
    const parsed = parseSessionIdentity(item, referenceDate);
    if (!parsed) continue;
    if (
      parsed.campus === target.campus &&
      parsed.date === target.date &&
      parsed.normalizedTitle === target.normalizedTitle &&
      parsed.timeSignature === target.timeSignature
    ) {
      return item;
    }
  }

  return null;
}

/**
 * True when an existing session shares the same campus, normalized title,
 * campus-local date, and clock time (case, whitespace, and `"11AM"` vs
 * `"11:00 AM"` insensitive). False for different dates, times, or campuses,
 * and fails closed on ambiguous titles.
 */
export function isDuplicateSession(
  candidate: SessionDescriptor,
  existing: SessionDescriptor | SessionDescriptor[],
  referenceDate: Date = new Date(),
): boolean {
  return findDuplicateSession(candidate, existing, referenceDate) !== null;
}

function scoreTitleSimilarity(queryNormalized: string, candidateNormalized: string): number {
  if (!queryNormalized) return 1;
  if (!candidateNormalized) return 0;
  if (queryNormalized === candidateNormalized) return 1;

  const queryTokens = queryNormalized.split(' ').filter(Boolean);
  const candidateTokens = candidateNormalized.split(' ').filter(Boolean);
  if (queryTokens.length === 0 || candidateTokens.length === 0) return 0;

  let matchedSum = 0;
  for (const qt of queryTokens) {
    if (candidateTokens.includes(qt)) {
      matchedSum += 1;
    } else if (candidateTokens.some((ct) => ct.startsWith(qt))) {
      matchedSum += 0.75;
    } else if (qt.length >= 3 && candidateTokens.some((ct) => ct.includes(qt))) {
      matchedSum += 0.5;
    }
  }

  if (matchedSum === 0) return 0;

  const recall = matchedSum / queryTokens.length;
  const unionSize = new Set([...queryTokens, ...candidateTokens]).size;
  const jaccard = matchedSum / unionSize;

  let phraseBonus = 0;
  if (candidateNormalized.startsWith(queryNormalized)) {
    phraseBonus = 0.15;
  } else if (candidateNormalized.includes(queryNormalized)) {
    phraseBonus = 0.08;
  }

  return Math.min(0.99, 0.65 * recall + 0.25 * jaccard + phraseBonus);
}

function scoreDateProximity(
  candidateDate: string,
  targetIsoDate: string | null,
): { dateScore: number; distanceDays: number | null } {
  if (!targetIsoDate) return { dateScore: 1, distanceDays: null };
  const days = diffIsoDays(candidateDate, targetIsoDate);
  if (days === null) return { dateScore: 0, distanceDays: null };
  return {
    dateScore: 1 / (1 + days / 7),
    distanceDays: days,
  };
}

function parseRockOccurrenceBase(occ: RockEventOccurrenceInput): {
  baseTitle: string;
  rawTime: string;
  normalizedTime: string;
  timeSignature: string;
  dateSuffix: string | null;
} {
  const { text, dateSuffix } = stripTrailingDateSuffix(collapseWhitespace(occ.name));
  const m = text.match(TRAILING_SCHEDULE_TIME_PATTERN);
  const trailingValidTime = m && normalizeSessionTime(m[2]) !== null ? m[2] : '';
  const baseTitle = trailingValidTime && m ? m[1].trim() : text;
  const timeFields = resolveTimeFields(occ.time?.trim() || trailingValidTime);
  return {
    baseTitle: baseTitle || text,
    ...timeFields,
    dateSuffix,
  };
}

function buildScoredEventMatch(params: {
  key: string;
  source: EventMatchSource;
  campus: RunsheetCampusCode;
  date: string;
  title: string;
  normalizedTitle: string;
  venue: string | null;
  queryNormalized: string;
  targetIsoDate: string | null;
  sessions: EventMatchSession[];
}): EventMatch | null {
  const titleScore = scoreTitleSimilarity(params.queryNormalized, params.normalizedTitle);
  if (params.queryNormalized && titleScore === 0) return null;

  const { dateScore, distanceDays } = scoreDateProximity(params.date, params.targetIsoDate);
  const score = params.queryNormalized ? 0.65 * titleScore + 0.35 * dateScore : dateScore;

  return {
    key: params.key,
    source: params.source,
    campus: params.campus,
    date: params.date,
    title: params.title,
    normalizedTitle: params.normalizedTitle,
    venue: params.venue,
    score,
    titleScore,
    dateScore,
    dateDistanceDays: distanceDays,
    sessions: params.sessions,
  };
}

function resolveRockOccurrenceCampus(
  occ: RockEventOccurrenceInput,
  queryCampus: RunsheetCampusCode,
): boolean {
  const nameCampuses = extractRunsheetCampuses(occ.name);
  if (nameCampuses.length > 1) return false;
  if (nameCampuses.length === 1 && nameCampuses[0] !== queryCampus) return false;
  if (occ.campus != null && occ.campus !== queryCampus) return false;
  if (occ.campus == null && nameCampuses.length === 0) return false;
  return true;
}

/**
 * Searches existing Runsheet events and campus-scoped Rock occurrences for
 * a given campus, query, and optional target date.
 *
 * Results always rank Runsheet events before Rock occurrences, exclude other
 * campuses and ambiguous titles, score title similarity and date proximity,
 * and mark which sessions already have a Runsheet channel.
 */
export function findEventMatches(input: FindEventMatchesInput): EventMatch[] {
  const { campus, runsheetChannels, rockOccurrences = [], limit } = input;
  if (!isCampusCode(campus)) return [];

  const referenceDate = input.referenceDate ?? new Date();
  const queryNormalized = normalizeEventTitle(input.query || '', campus);
  const targetIsoDate = input.date
    ? parseCampusLocalIsoDate(input.date, campus, referenceDate)
    : null;

  if (!queryNormalized && !targetIsoDate) return [];

  const runsheetGroups = groupRunsheetEvents(runsheetChannels, referenceDate).filter(
    (g) => g.campus === campus,
  );

  // Index existing runsheet sessions by (date, normalizedTitle, timeSignature)
  // so Rock occurrences can mark which sessions already have runsheets.
  const runsheetSessionIndex = new Map<string, { channelId: number; channelName: string }>();
  for (const group of runsheetGroups) {
    for (const session of group.sessions) {
      if (!session.timeSignature) continue;
      const key = `${group.date}:${group.normalizedTitle}:${session.timeSignature}`;
      if (!runsheetSessionIndex.has(key)) {
        runsheetSessionIndex.set(key, { channelId: session.channelId, channelName: session.name });
      }
    }
  }

  const matches: EventMatch[] = [];

  for (const group of runsheetGroups) {
    const match = buildScoredEventMatch({
      key: `runsheet:${group.key}`,
      source: 'runsheet',
      campus,
      date: group.date,
      title: group.title,
      normalizedTitle: group.normalizedTitle,
      venue: null,
      queryNormalized,
      targetIsoDate,
      sessions: group.sessions.map((s) => ({
        time: s.time,
        normalizedTime: s.normalizedTime,
        timeSignature: s.timeSignature,
        hasRunsheet: true,
        channelId: s.channelId,
        channelName: s.name,
      })),
    });
    if (match) matches.push(match);
  }

  // Group Rock occurrences for the query campus by (date, normalizedTitle).
  const rockGroups = new Map<
    string,
    {
      date: string;
      title: string;
      normalizedTitle: string;
      venue: string | null;
      sessions: EventMatchSession[];
    }
  >();

  for (const occ of rockOccurrences || []) {
    if (!occ || typeof occ.name !== 'string') continue;
    if (!resolveRockOccurrenceCampus(occ, campus)) continue;
    const occDate = parseCampusLocalIsoDate(occ.date, campus, referenceDate);
    if (!occDate) continue;

    const parsed = parseRockOccurrenceBase(occ);
    if (parsed.dateSuffix && parsed.dateSuffix !== occDate) continue;

    const normalizedTitle = normalizeEventTitle(parsed.baseTitle, campus);
    if (!normalizedTitle) continue;

    const groupKey = `${occDate}:${normalizedTitle}`;
    let rockGroup = rockGroups.get(groupKey);
    if (!rockGroup) {
      rockGroup = {
        date: occDate,
        title: parsed.baseTitle,
        normalizedTitle,
        venue: occ.venue?.trim() || null,
        sessions: [],
      };
      rockGroups.set(groupKey, rockGroup);
    } else if (!rockGroup.venue && occ.venue?.trim()) {
      rockGroup.venue = occ.venue.trim();
    }

    let existing = parsed.timeSignature
      ? runsheetSessionIndex.get(`${occDate}:${normalizedTitle}:${parsed.timeSignature}`)
      : undefined;
    if (!existing && parsed.timeSignature && occ.venue?.trim()) {
      try {
        const venueQualifiedTitle = normalizeEventTitle(
          composeEventPrefix(campus, parsed.baseTitle, occ.venue),
          campus,
        );
        if (venueQualifiedTitle) {
          existing = runsheetSessionIndex.get(
            `${occDate}:${venueQualifiedTitle}:${parsed.timeSignature}`,
          );
        }
      } catch {
        // Ignore invalid venue markers; occurrence still falls back to base match.
      }
    }

    rockGroup.sessions.push({
      time: parsed.rawTime,
      normalizedTime: parsed.normalizedTime,
      timeSignature: parsed.timeSignature,
      hasRunsheet: Boolean(existing),
      channelId: existing?.channelId,
      channelName: existing?.channelName,
      scheduleId: occ.scheduleId,
    });
  }

  for (const [groupKey, rockGroup] of rockGroups) {
    rockGroup.sessions.sort((a, b) =>
      compareSessionsByTime(a.timeSignature, a.scheduleId ?? 0, b.timeSignature, b.scheduleId ?? 0),
    );
    const match = buildScoredEventMatch({
      key: `rock:${campus}:${groupKey}`,
      source: 'rock',
      campus,
      date: rockGroup.date,
      title: rockGroup.title,
      normalizedTitle: rockGroup.normalizedTitle,
      venue: rockGroup.venue,
      queryNormalized,
      targetIsoDate,
      sessions: rockGroup.sessions,
    });
    if (match) matches.push(match);
  }

  matches.sort((a, b) => {
    if (a.source !== b.source) return a.source === 'runsheet' ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    const distA = a.dateDistanceDays ?? Infinity;
    const distB = b.dateDistanceDays ?? Infinity;
    if (distA !== distB) return distA - distB;
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    return a.normalizedTitle.localeCompare(b.normalizedTitle);
  });

  return limit != null ? matches.slice(0, Math.max(0, limit)) : matches;
}
