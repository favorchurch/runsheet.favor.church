/**
 * Pure rules for event suggestions: the Supabase table prefix, input
 * validation and normalization, the pending-duplicate key, and row mapping.
 */

import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from './runsheetCampus';
import {
  buildEventSessionTitle,
  normalizeEventTitle,
  normalizeSessionTime,
  parseCampusLocalIsoDate,
} from './runsheetEvents';

/** Safe Postgres identifier prefix; every table this app owns starts with it. */
export const SUPABASE_PREFIX_PATTERN = /^runsheet_[a-z0-9_]*$/;
/** Keeps `<prefix>event_suggestions_pending_dedupe_key` within Postgres's 63-byte limit. */
export const MAX_SUPABASE_PREFIX_LENGTH = 24;
export const MAX_SUGGESTION_SESSIONS = 12;
const MAX_TEXT_LENGTH = 200;

export type EventSuggestionSource = 'runsheet' | 'rock';
export type EventSuggestionStatus = 'pending' | 'accepted' | 'dismissed';
export const EVENT_SUGGESTION_STATUSES: readonly EventSuggestionStatus[] = ['pending', 'accepted', 'dismissed'];

/** A row of `<prefix>event_suggestions` as Supabase returns it. */
export interface EventSuggestionRow {
  id: string;
  campus: RunsheetCampusCode;
  title: string;
  event_date: string;
  sessions: string[];
  venue: string | null;
  source: EventSuggestionSource;
  source_ref: string | null;
  dedupe_key: string;
  status: EventSuggestionStatus;
  suggested_by_person_id: number;
  resolved_by_person_id: number | null;
  created_runsheet_ids: number[];
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface EventSuggestion {
  id: string;
  campus: RunsheetCampusCode;
  title: string;
  date: string;
  sessions: string[];
  venue: string | null;
  source: EventSuggestionSource;
  sourceRef: string | null;
  status: EventSuggestionStatus;
  suggestedByPersonId: number;
  resolvedByPersonId: number | null;
  createdRunsheetIds: number[];
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface EventSuggestionInput {
  campus: RunsheetCampusCode;
  title: string;
  /** Event date in any form `parseCampusLocalIsoDate` accepts, campus-local. */
  date: string;
  /** Session start times, e.g. `["9AM", "11:30AM"]`. */
  sessionTimes: string[];
  venue?: string;
  source?: EventSuggestionSource;
  /** Where the suggestion came from, e.g. a Rock schedule id. */
  sourceRef?: string;
}

export interface NormalizedEventSuggestion {
  campus: RunsheetCampusCode;
  title: string;
  eventDate: string;
  sessions: string[];
  venue: string | null;
  source: EventSuggestionSource;
  sourceRef: string | null;
  dedupeKey: string;
}

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * The configured prefix, or null when it is unset or not a safe identifier
 * prefix. There is no default: an unset prefix must not silently point a
 * preview deployment at the production table.
 */
export function resolveSupabasePrefix(raw: string | undefined): string | null {
  const prefix = (raw ?? '').trim();
  if (!prefix) return null;
  return prefix.length <= MAX_SUPABASE_PREFIX_LENGTH && SUPABASE_PREFIX_PATTERN.test(prefix) ? prefix : null;
}

export function eventSuggestionsTableName(prefix: string): string {
  if (!SUPABASE_PREFIX_PATTERN.test(prefix)) throw new Error('Invalid Supabase table prefix.');
  return `${prefix}event_suggestions`;
}

export function isCampusCode(value: unknown): value is RunsheetCampusCode {
  return (RUNSHEET_CAMPUS_CODES as readonly unknown[]).includes(value);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isSuggestionId(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/**
 * One pending suggestion per event: same campus, campus-local date and
 * normalized title (case, punctuation and a leading campus code ignored).
 */
export function buildSuggestionDedupeKey(campus: RunsheetCampusCode, isoDate: string, title: string): string {
  return `${campus}|${isoDate}|${normalizeEventTitle(title, campus)}`;
}

/**
 * Validates a suggestion with the same title rules runsheet creation uses, so
 * an accepted suggestion can always be created. Session times are normalized
 * (`9:00 am` → `9AM`), de-duplicated and sorted.
 */
export function normalizeEventSuggestionInput(input: EventSuggestionInput): Validated<NormalizedEventSuggestion> {
  const fail = (error: string): Validated<NormalizedEventSuggestion> => ({ ok: false, error });
  const campus = input?.campus;
  if (!isCampusCode(campus)) return fail('Invalid campus.');

  const title = cleanText(input.title);
  if (!title) return fail('Event title is required.');
  if (title.length > MAX_TEXT_LENGTH) return fail('Event title is too long.');

  const eventDate = parseCampusLocalIsoDate(String(input.date ?? ''), campus);
  if (!eventDate) return fail('Invalid event date.');

  const venue = cleanText(input.venue) || null;
  if (venue && venue.length > MAX_TEXT_LENGTH) return fail('Event venue is too long.');

  const times = Array.isArray(input.sessionTimes) ? input.sessionTimes : [];
  const bySignature = new Map<string, string>();
  for (const raw of times) {
    const parsed = normalizeSessionTime(typeof raw === 'string' ? raw : '');
    if (!parsed) return fail(`Invalid session time "${String(raw)}".`);
    bySignature.set(parsed.signature, parsed.compact);
  }
  if (bySignature.size === 0) return fail('Add at least one session time.');
  if (bySignature.size > MAX_SUGGESTION_SESSIONS) {
    return fail(`An event can have at most ${MAX_SUGGESTION_SESSIONS} sessions.`);
  }
  const sessions = [...bySignature.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, compact]) => compact);

  try {
    buildEventSessionTitle({ campus, title, date: eventDate, time: sessions[0] });
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'Invalid event.');
  }

  const source = input.source ?? 'runsheet';
  if (source !== 'runsheet' && source !== 'rock') return fail('Invalid suggestion source.');
  const sourceRef = cleanText(input.sourceRef) || null;
  if (sourceRef && sourceRef.length > MAX_TEXT_LENGTH) return fail('Suggestion source reference is too long.');

  return {
    ok: true,
    value: {
      campus,
      title,
      eventDate,
      sessions,
      venue,
      source,
      sourceRef,
      dedupeKey: buildSuggestionDedupeKey(campus, eventDate, title),
    },
  };
}

/** An accept that stops this long before storing runsheet ids may be retried. */
export const STALLED_ACCEPT_MS = 10 * 60 * 1000;

/**
 * An accept that never recorded its runsheets (the request died mid-create, or
 * storing the ids failed) and is old enough that it is not still running.
 * Retrying it is safe because the runsheet create is idempotent.
 */
export function isStalledAccept(row: Pick<EventSuggestionRow, 'status' | 'created_runsheet_ids' | 'resolved_at'>, nowMs: number): boolean {
  if (row.status !== 'accepted' || !row.resolved_at) return false;
  if (Array.isArray(row.created_runsheet_ids) && row.created_runsheet_ids.length > 0) return false;
  const resolvedMs = Date.parse(row.resolved_at);
  return Number.isFinite(resolvedMs) && nowMs - resolvedMs >= STALLED_ACCEPT_MS;
}

export function toEventSuggestion(row: EventSuggestionRow): EventSuggestion {
  return {
    id: row.id,
    campus: row.campus,
    title: row.title,
    date: row.event_date,
    sessions: Array.isArray(row.sessions) ? row.sessions : [],
    venue: row.venue ?? null,
    source: row.source,
    sourceRef: row.source_ref ?? null,
    status: row.status,
    suggestedByPersonId: row.suggested_by_person_id,
    resolvedByPersonId: row.resolved_by_person_id ?? null,
    createdRunsheetIds: Array.isArray(row.created_runsheet_ids) ? row.created_runsheet_ids.map(Number) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at ?? null,
  };
}
