'use server';

import { assertCallerMayWrite, CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { ALL_CAMPUSES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { runsheetEditCampuses, runsheetViewCampusScope } from '@/lib/runsheetChannelAccess';
import { hasFullEditorRole } from '@/lib/permissions';
import {
  EVENT_SUGGESTION_STATUSES,
  eventSuggestionsTableName,
  isCampusCode,
  isStalledAccept,
  isSuggestionId,
  normalizeEventSuggestionInput,
  toEventSuggestion,
  type EventSuggestion,
  type EventSuggestionInput,
  type EventSuggestionRow,
  type EventSuggestionStatus,
} from '@/lib/eventSuggestions';
import { getSupabaseServerClient } from '@/server-actions/internal/supabaseClient';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { rockCreateEventRunsheets, type EventSessionResult } from '@/server-actions/rockCreateEventRunsheets';

export interface SuggestEventResult {
  success: boolean;
  suggestion?: EventSuggestion;
  /** A pending suggestion for the same event already existed and is returned instead. */
  existing?: boolean;
  error?: string;
}

export interface ListEventSuggestionsInput {
  campus: RunsheetCampusCode;
  status?: EventSuggestionStatus;
}

export interface ListEventSuggestionsResult {
  success: boolean;
  suggestions: EventSuggestion[];
  error?: string;
}

export interface ResolveEventSuggestionInput {
  id: string;
  action: 'accept' | 'dismiss';
}

export interface ResolveEventSuggestionResult {
  success: boolean;
  suggestion?: EventSuggestion;
  /** Per-session outcome of the runsheet create, on the accept that ran it. */
  sessions?: EventSessionResult[];
  /** Another request resolved this suggestion first; nothing was created by this one. */
  alreadyResolved?: boolean;
  error?: string;
}

const UNAVAILABLE = 'Event suggestions are unavailable right now.';
const STORE_FAILED = 'Could not reach the event suggestion store. Please try again.';
const CAMPUS_DENIAL = 'You are not authorized for this runsheet campus.';
const EDIT_DENIAL = 'Unauthorized: Only runsheet editors can review event suggestions.';
const NOT_FOUND = 'This event suggestion no longer exists.';
const RETRY = 'This suggestion changed while you were reviewing it. Please try again.';
const SUPERSEDED = 'Some runsheets could not be created, and a newer suggestion for this event is now pending. Accept that one to retry.';
const UNIQUE_VIOLATION = '23505';
const LIST_LIMIT = 200;

type Session = Awaited<ReturnType<typeof getRockSession>>;

function inScope(scope: string[], campus: string): boolean {
  return scope.includes(ALL_CAMPUSES) || scope.includes(campus);
}

/** Full runsheet editor whose edit scope covers this campus. */
function canReviewCampus(session: Session, campus: string): boolean {
  return hasFullEditorRole(session) && inScope(runsheetEditCampuses(session), campus);
}

function logStoreError(action: string, error: unknown) {
  const message = error && typeof error === 'object' && 'message' in error ? (error as { message: unknown }).message : error;
  console.error(`[event-suggestions] ${action} failed`, message);
}

/**
 * Starts a fresh query on the suggestions table each call (a query builder is
 * single-use), or null when the store is not configured.
 */
function suggestionsTable() {
  const db = getSupabaseServerClient();
  if (!db.ok) {
    console.warn('[event-suggestions] store unavailable', db.reason);
    return null;
  }
  const name = eventSuggestionsTableName(db.prefix);
  return () => db.client.from(name);
}
type SuggestionsTable = NonNullable<ReturnType<typeof suggestionsTable>>;

async function findPendingByDedupeKey(table: SuggestionsTable, dedupeKey: string) {
  return table().select('*').eq('dedupe_key', dedupeKey).eq('status', 'pending').limit(1).maybeSingle();
}

/**
 * Suggests a non-Sunday event to the campus's runsheet editors. Any runsheet
 * viewer may suggest for a campus in their view scope. Writes only to the
 * suggestion store, never to Rock. A pending suggestion for the same event is
 * returned instead of a second one.
 */
export async function suggestEvent(input: EventSuggestionInput): Promise<SuggestEventResult> {
  try {
    const session = await getRockSession();
    const access = assertRunsheetViewAccess(session);
    if (!access.allowed) return { success: false, error: access.error };

    const normalized = normalizeEventSuggestionInput(input);
    if (!normalized.ok) return { success: false, error: normalized.error };
    const s = normalized.value;
    if (!inScope(runsheetViewCampusScope(session), s.campus)) return { success: false, error: CAMPUS_DENIAL };

    const personId = Number(session?.personId);
    if (!Number.isInteger(personId) || personId <= 0) {
      return { success: false, error: 'Could not identify your Rock profile.' };
    }

    const table = suggestionsTable();
    if (!table) return { success: false, error: UNAVAILABLE };

    const prior = await findPendingByDedupeKey(table, s.dedupeKey);
    if (prior.error) {
      logStoreError('pending lookup', prior.error);
      return { success: false, error: STORE_FAILED };
    }
    if (prior.data) return { success: true, existing: true, suggestion: toEventSuggestion(prior.data as EventSuggestionRow) };

    assertCallerMayWrite({ method: 'POST', path: 'event_suggestions' });
    const inserted = await table()
      .insert({
        campus: s.campus,
        title: s.title,
        event_date: s.eventDate,
        sessions: s.sessions,
        venue: s.venue,
        source: s.source,
        source_ref: s.sourceRef,
        dedupe_key: s.dedupeKey,
        status: 'pending',
        suggested_by_person_id: personId,
      })
      .select('*')
      .single();

    if (inserted.error?.code === UNIQUE_VIOLATION) {
      // A concurrent suggestion for the same event won the partial unique index.
      const winner = await findPendingByDedupeKey(table, s.dedupeKey);
      if (winner.data) return { success: true, existing: true, suggestion: toEventSuggestion(winner.data as EventSuggestionRow) };
      logStoreError('pending lookup after conflict', winner.error);
      return { success: false, error: STORE_FAILED };
    }
    if (inserted.error || !inserted.data) {
      logStoreError('insert', inserted.error);
      return { success: false, error: STORE_FAILED };
    }
    return { success: true, suggestion: toEventSuggestion(inserted.data as EventSuggestionRow) };
  } catch (err) {
    if (err instanceof CallerRefused) return { success: false, error: err.message };
    logStoreError('suggest', err);
    return { success: false, error: STORE_FAILED };
  }
}

/** Suggestions for one campus (pending by default), for that campus's runsheet editors only. */
export async function listEventSuggestions(input: ListEventSuggestionsInput): Promise<ListEventSuggestionsResult> {
  try {
    const campus = input?.campus;
    if (!isCampusCode(campus)) return { success: false, suggestions: [], error: 'Invalid campus.' };
    const status = input.status ?? 'pending';
    if (!EVENT_SUGGESTION_STATUSES.includes(status)) return { success: false, suggestions: [], error: 'Invalid status.' };

    const session = await getRockSession();
    if (!hasFullEditorRole(session)) return { success: false, suggestions: [], error: EDIT_DENIAL };
    if (!canReviewCampus(session, campus)) return { success: false, suggestions: [], error: CAMPUS_DENIAL };

    const table = suggestionsTable();
    if (!table) return { success: false, suggestions: [], error: UNAVAILABLE };

    const { data, error } = await table()
      .select('*')
      .eq('campus', campus)
      .eq('status', status)
      .order('event_date', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(LIST_LIMIT);
    if (error) {
      logStoreError('list', error);
      return { success: false, suggestions: [], error: STORE_FAILED };
    }
    return { success: true, suggestions: ((data || []) as EventSuggestionRow[]).map(toEventSuggestion) };
  } catch (err) {
    logStoreError('list', err);
    return { success: false, suggestions: [], error: STORE_FAILED };
  }
}

export interface CountPendingEventSuggestionsResult {
  success: boolean;
  count: number;
  firstCampus: RunsheetCampusCode | null;
}

/**
 * How many suggestions are pending across several campuses, in one request. Each campus keeps the
 * same editor and scope checks as listEventSuggestions; a campus that fails or is refused counts 0.
 */
export async function countPendingEventSuggestions(input: { campuses: RunsheetCampusCode[] }): Promise<CountPendingEventSuggestionsResult> {
  const campuses = [...new Set(Array.isArray(input?.campuses) ? input.campuses : [])].filter(isCampusCode);
  const results = await Promise.all(campuses.map((campus) => listEventSuggestions({ campus })));
  return {
    success: results.some((r) => r.success),
    count: results.reduce((sum, r) => sum + (r.success ? r.suggestions.length : 0), 0),
    firstCampus: campuses[results.findIndex((r) => r.success && r.suggestions.length > 0)] ?? null,
  };
}

/**
 * Accepts or dismisses a pending suggestion. Only an editor of the
 * suggestion's campus may resolve it. The status moves off `pending` through
 * a conditional update first, so of any concurrent or repeated requests
 * exactly one runs the (itself idempotent) runsheet create. If that create
 * fails, the suggestion returns to pending so an editor can retry.
 */
export async function resolveEventSuggestion(input: ResolveEventSuggestionInput): Promise<ResolveEventSuggestionResult> {
  try {
    const action = input?.action;
    if (action !== 'accept' && action !== 'dismiss') return { success: false, error: 'Invalid action.' };
    if (!isSuggestionId(input.id)) return { success: false, error: NOT_FOUND };

    const session = await getRockSession();
    if (!hasFullEditorRole(session)) return { success: false, error: EDIT_DENIAL };
    const personId = Number(session?.personId);
    if (!Number.isInteger(personId) || personId <= 0) {
      return { success: false, error: 'Could not identify your Rock profile.' };
    }

    const table = suggestionsTable();
    if (!table) return { success: false, error: UNAVAILABLE };

    const current = await table().select('*').eq('id', input.id).maybeSingle();
    if (current.error) {
      logStoreError('load', current.error);
      return { success: false, error: STORE_FAILED };
    }
    const row = current.data as EventSuggestionRow | null;
    // Another campus's suggestion is reported exactly like a missing one.
    if (!row || !canReviewCampus(session, row.campus)) return { success: false, error: NOT_FOUND };

    const targetStatus: EventSuggestionStatus = action === 'accept' ? 'accepted' : 'dismissed';
    const now = new Date().toISOString();
    // A pending row is claimed by moving it off pending. A stalled accept is
    // re-claimed by its old resolved_at, so only one retry takes it over.
    // The claim clears stored runsheet ids: the create reports sessions that
    // already exist, and an empty list lets a claim that dies mid-create be
    // retaken once it counts as stalled.
    const retakeStalled = action === 'accept' && isStalledAccept(row, Date.now());
    assertCallerMayWrite({ method: 'PATCH', path: 'event_suggestions' });
    const claimQuery = table()
      .update({
        status: targetStatus,
        resolved_by_person_id: personId,
        resolved_at: now,
        updated_at: now,
        ...(action === 'accept' ? { created_runsheet_ids: [] } : {}),
      })
      .eq('id', row.id)
      .eq('campus', row.campus);
    const claim = await (retakeStalled
      ? claimQuery.eq('status', 'accepted').eq('resolved_at', row.resolved_at as string)
      : claimQuery.eq('status', 'pending')
    )
      .select('*')
      .maybeSingle();
    if (claim.error) {
      logStoreError('claim', claim.error);
      return { success: false, error: STORE_FAILED };
    }

    if (!claim.data) {
      // Lost the race or already resolved: report the stored outcome, create nothing.
      const latest = await table().select('*').eq('id', row.id).maybeSingle();
      if (latest.error) {
        logStoreError('reload after lost claim', latest.error);
        return { success: false, error: STORE_FAILED };
      }
      const latestRow = latest.data as EventSuggestionRow | null;
      if (!latestRow) return { success: false, error: NOT_FOUND };
      // Back to pending: a failed accept reopened it between our reads.
      if (latestRow.status === 'pending') return { success: false, error: RETRY };
      if (latestRow.status === targetStatus) {
        return { success: true, alreadyResolved: true, suggestion: toEventSuggestion(latestRow) };
      }
      return {
        success: false,
        alreadyResolved: true,
        suggestion: toEventSuggestion(latestRow),
        error: `This suggestion was already ${latestRow.status}.`,
      };
    }

    const claimed = claim.data as EventSuggestionRow;
    if (action === 'dismiss') return { success: true, suggestion: toEventSuggestion(claimed) };

    const created = await rockCreateEventRunsheets({
      campus: claimed.campus,
      title: claimed.title,
      date: claimed.event_date,
      sessionTimes: claimed.sessions,
      venue: claimed.venue ?? undefined,
    });
    const runsheetIds = created.sessions.flatMap((s) => (typeof s.id === 'number' ? [s.id] : []));

    if (!created.success) {
      // Reopen for a retry; the create path reports already-made sessions as existing.
      const reopened = await table()
        .update({
          status: 'pending',
          resolved_by_person_id: null,
          resolved_at: null,
          created_runsheet_ids: runsheetIds,
          updated_at: new Date().toISOString(),
        })
        .eq('id', claimed.id)
        .eq('status', 'accepted')
        .select('*')
        .maybeSingle();
      if (reopened.error?.code === UNIQUE_VIOLATION) {
        // A newer pending suggestion for this event took the slot meanwhile:
        // close this one as superseded rather than leave it falsely accepted.
        const superseded = await table()
          .update({ status: 'dismissed', created_runsheet_ids: runsheetIds, updated_at: new Date().toISOString() })
          .eq('id', claimed.id)
          .eq('status', 'accepted')
          .select('*')
          .maybeSingle();
        if (superseded.error) logStoreError('supersede after failed create', superseded.error);
        return {
          success: false,
          sessions: created.sessions,
          suggestion: toEventSuggestion((superseded.data as EventSuggestionRow | null) ?? claimed),
          error: SUPERSEDED,
        };
      }
      // Any other reopen failure leaves it accepted without runsheet ids,
      // which a later accept may retake once it counts as stalled.
      if (reopened.error) logStoreError('reopen after failed create', reopened.error);
      return {
        success: false,
        sessions: created.sessions,
        suggestion: toEventSuggestion((reopened.data as EventSuggestionRow | null) ?? claimed),
        error: created.error || 'Some runsheets could not be created. Please try again.',
      };
    }

    const stored = await table()
      .update({ created_runsheet_ids: runsheetIds, updated_at: new Date().toISOString() })
      .eq('id', claimed.id)
      .eq('status', 'accepted')
      .select('*')
      .maybeSingle();
    if (stored.error) logStoreError('store runsheet ids', stored.error);
    return {
      success: true,
      sessions: created.sessions,
      suggestion: toEventSuggestion((stored.data as EventSuggestionRow | null) ?? { ...claimed, created_runsheet_ids: runsheetIds }),
    };
  } catch (err) {
    if (err instanceof CallerRefused) return { success: false, error: err.message };
    logStoreError('resolve', err);
    return { success: false, error: STORE_FAILED };
  }
}
