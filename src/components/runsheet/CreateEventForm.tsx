'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HiArrowRight, HiPlus, HiXMark } from 'react-icons/hi2';
import toast from 'react-hot-toast';
import {
  ALL_CAMPUSES,
  RUNSHEET_CAMPUS_CODES,
  type RunsheetCampusCode,
} from '@/lib/runsheetCampus';
import {
  buildEventSessionTitle,
  findDuplicateSession,
  getCampusTodayIso,
  normalizeSessionTime,
  type EventMatch,
} from '@/lib/runsheetEvents';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import type { RunsheetDetails } from '@/types/Runsheet';
import type { RockRosterAssignmentsResult } from '@/server-actions/rockGetRosterAssignments';
import { EventMatchList } from './EventMatchList';

const MAX_SESSIONS = 12;
const SEARCH_DEBOUNCE_MS = 250;

/**
 * Campuses the signed-in editor may create a special event for.
 * Fails closed when the scope is missing or empty.
 */
export function allowedEventCampuses(
  runsheetCampuses: string[] | undefined,
): RunsheetCampusCode[] {
  if (!runsheetCampuses?.length) return [];
  if (runsheetCampuses.includes(ALL_CAMPUSES)) return [...RUNSHEET_CAMPUS_CODES];
  return RUNSHEET_CAMPUS_CODES.filter((code) => runsheetCampuses.includes(code));
}

type ExistingSessionRecord =
  | { id: number; name: string; time?: string }
  | {
      id: number;
      campus: RunsheetCampusCode;
      title: string;
      date: string;
      time: string;
    };

function collectExistingSessionRecords(matches: EventMatch[]): ExistingSessionRecord[] {
  const seenIds = new Set<number>();
  const records: ExistingSessionRecord[] = [];
  for (const match of matches) {
    for (const session of match.sessions) {
      if (!session.hasRunsheet || session.channelId == null) continue;
      if (seenIds.has(session.channelId)) continue;
      seenIds.add(session.channelId);
      const time = session.normalizedTime || session.time;
      records.push(
        session.channelName
          ? { id: session.channelId, name: session.channelName, time }
          : {
              id: session.channelId,
              campus: match.campus,
              title: match.title,
              date: match.date,
              time,
            },
      );
    }
  }
  return records;
}

export interface CreateEventFormProps {
  runsheetCampuses?: string[];
  homeCampus?: RunsheetCampusCode | null;
  onCreated?: (
    channelId: number,
    title: string,
    createdData?: RunsheetDetails,
    rosterData?: RockRosterAssignmentsResult,
    additionalChannels?: Array<{ id: number; name: string }>,
  ) => void;
  onPartialCreated?: (channels: Array<{ id: number; name: string }>) => void;
  onOpenExisting?: (channelId: number) => void;
  onCancel?: () => void;
}

export function CreateEventForm({
  runsheetCampuses,
  homeCampus = null,
  onCreated,
  onPartialCreated,
  onOpenExisting,
  onCancel,
}: CreateEventFormProps) {
  const campuses = useMemo(() => allowedEventCampuses(runsheetCampuses), [runsheetCampuses]);
  const initialCampus: RunsheetCampusCode | '' =
    homeCampus && campuses.includes(homeCampus) ? homeCampus : campuses[0] ?? '';

  const [campus, setCampus] = useState<RunsheetCampusCode | ''>(initialCampus);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState<string>(() =>
    initialCampus ? getCampusTodayIso(initialCampus) : '',
  );
  const [venue, setVenue] = useState('');
  const [sessionTimes, setSessionTimes] = useState<string[]>(['9AM']);
  const [copyFromFirst, setCopyFromFirst] = useState(false);

  const [dateTouched, setDateTouched] = useState(false);
  const [matches, setMatches] = useState<EventMatch[]>([]);
  const [locallyCreatedRecords, setLocallyCreatedRecords] = useState<
    Array<{ id: number; name: string; time?: string }>
  >([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [status, setStatus] = useState<{
    type: 'idle' | 'loading' | 'success' | 'error';
    message?: string;
  }>({ type: 'idle' });

  const searchRequestIdRef = useRef(0);
  const mountedRef = useRef(true);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Keep selected campus within allowed scope if props change.
  useEffect(() => {
    if (campus && campuses.includes(campus)) return;
    const next = homeCampus && campuses.includes(homeCampus) ? homeCampus : campuses[0] ?? '';
    setCampus(next);
    if (next && !date) {
      setDate(getCampusTodayIso(next));
    }
  }, [campuses, campus, homeCampus, date]);

  // Debounced live event search before submit when typing title or picking date.
  useEffect(() => {
    const trimmedTitle = title.trim();
    const shouldSearch = Boolean(campus) && (trimmedTitle.length > 0 || (dateTouched && Boolean(date)));

    if (!shouldSearch || !campus) {
      searchRequestIdRef.current += 1;
      setMatches([]);
      setHasSearched(false);
      setIsSearching(false);
      setSearchError(null);
      return;
    }

    const reqId = ++searchRequestIdRef.current;
    setIsSearching(true);
    setSearchError(null);
    setMatches((prev) => prev.filter((m) => m.campus === campus));

    const timer = setTimeout(async () => {
      try {
        const res = await rockSearchEvents({
          campus,
          query: trimmedTitle,
          date: date || undefined,
        });
        if (searchRequestIdRef.current !== reqId) return;
        if (res.success) {
          setMatches(res.matches || []);
          setSearchError(null);
        } else {
          setMatches([]);
          setSearchError(res.error || 'Could not search existing events.');
        }
        setHasSearched(true);
      } catch (err) {
        if (searchRequestIdRef.current !== reqId) return;
        setMatches([]);
        setSearchError(err instanceof Error ? err.message : 'Could not search existing events.');
        setHasSearched(true);
      } finally {
        if (searchRequestIdRef.current === reqId) {
          setIsSearching(false);
        }
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      searchRequestIdRef.current += 1;
    };
  }, [campus, title, date, dateTouched]);

  const campusMatches = useMemo(
    () => (campus ? matches.filter((m) => m.campus === campus) : []),
    [matches, campus],
  );
  const existingRecords = useMemo(() => {
    const records = collectExistingSessionRecords(campusMatches);
    const seenIds = new Set(records.map((r) => r.id));
    for (const created of locallyCreatedRecords) {
      if (seenIds.has(created.id)) continue;
      seenIds.add(created.id);
      records.push(created);
    }
    return records;
  }, [campusMatches, locallyCreatedRecords]);

  const sessionChecks = useMemo(() => {
    return sessionTimes.map((rawTime) => {
      const trimmed = rawTime.trim();
      const parsed = normalizeSessionTime(trimmed);
      if (!parsed || !campus || !title.trim() || !date) {
        return {
          rawTime,
          parsed,
          titleError: null as string | null,
          duplicateId: null as number | null,
        };
      }

      let titleError: string | null = null;
      try {
        buildEventSessionTitle({
          campus,
          title,
          date,
          time: trimmed,
        });
      } catch (err) {
        titleError = err instanceof Error ? err.message : 'Invalid event details.';
      }

      const duplicate = titleError
        ? null
        : findDuplicateSession(
            {
              campus,
              title,
              date,
              time: trimmed,
            },
            existingRecords,
          );

      return { rawTime, parsed, titleError, duplicateId: duplicate?.id ?? null };
    });
  }, [sessionTimes, campus, title, date, existingRecords]);

  const firstTitleError = sessionChecks.find((c) => c.titleError)?.titleError ?? null;
  const hasInvalidTime = sessionChecks.some((c) => !c.parsed);
  const allSessionsDuplicate =
    sessionChecks.length > 0 &&
    !hasInvalidTime &&
    !firstTitleError &&
    sessionChecks.every((c) => c.duplicateId !== null);
  const newSessionCount = new Set(
    sessionChecks.filter((c) => c.parsed && c.duplicateId === null).map((c) => c.parsed!.signature),
  ).size;

  const canSubmit =
    status.type !== 'loading' &&
    !isSearching &&
    campuses.length > 0 &&
    Boolean(campus) &&
    title.trim().length > 0 &&
    Boolean(date) &&
    sessionTimes.length > 0 &&
    !hasInvalidTime &&
    !firstTitleError &&
    !allSessionsDuplicate;

  const handleAddSession = () => {
    if (sessionTimes.length >= MAX_SESSIONS) return;
    setSessionTimes((prev) => [...prev, '']);
  };

  const handleUpdateSessionTime = (index: number, value: string) => {
    setSessionTimes((prev) => prev.map((t, i) => (i === index ? value : t)));
  };

  const handleRemoveSession = (index: number) => {
    if (sessionTimes.length <= 1) return;
    setSessionTimes((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUseMatch = (match: EventMatch) => {
    if (!campus || match.campus !== campus) return;
    setTitle(match.title);
    setDate(match.date);
    setDateTouched(true);
    if (match.venue?.trim()) {
      setVenue(match.venue.trim());
    }
    const seenSignatures = new Set<string>();
    const matchTimes: string[] = [];
    for (const session of match.sessions) {
      const raw = session.normalizedTime || session.time;
      const parsed = normalizeSessionTime(raw);
      if (!parsed || seenSignatures.has(parsed.signature)) continue;
      seenSignatures.add(parsed.signature);
      matchTimes.push(raw);
    }
    if (matchTimes.length > 0) {
      setSessionTimes(matchTimes.slice(0, MAX_SESSIONS));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !campus || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    setStatus({ type: 'loading' });
    try {
      const res = await rockCreateEventRunsheets({
        campus,
        title: title.trim(),
        date,
        sessionTimes: sessionTimes.map((t) => t.trim()),
        venue: venue.trim() || undefined,
        copyFromFirst: sessionTimes.length > 1 ? copyFromFirst : false,
      });

      if (!mountedRef.current) return;

      const resolvedSessions = (res.sessions || []).filter((s) => s.id != null);
      const createdSessions = resolvedSessions.filter((s) => s.status === 'created');
      const existingSessions = resolvedSessions.filter((s) => s.status === 'existing');
      const failedSessions = (res.sessions || []).filter((s) => s.status === 'failed');

      if (res.success && resolvedSessions.length > 0) {
        const first = resolvedSessions[0];
        let summary: string;
        if (createdSessions.length === 0) {
          summary =
            existingSessions.length === 1
              ? `Opened existing runsheet "${first.title}".`
              : `All ${existingSessions.length} sessions already existed.`;
        } else if (createdSessions.length === 1 && existingSessions.length === 0) {
          summary = `Created "${first.title}"!`;
        } else {
          summary = `Created ${createdSessions.length} session${createdSessions.length === 1 ? '' : 's'}${
            existingSessions.length > 0 ? ` (${existingSessions.length} already existed)` : ''
          }.`;
        }
        setStatus({ type: 'success', message: summary });
        toast.success(summary);

        if (onCreated && first.id != null) {
          onCreated(
            first.id,
            first.title,
            undefined,
            undefined,
            resolvedSessions.map((s) => ({ id: s.id!, name: s.title })),
          );
        }
        return;
      }

      if (resolvedSessions.length > 0) {
        const persisted = resolvedSessions.map((s) => ({
          id: s.id!,
          name: s.title,
          time: s.time,
        }));
        setLocallyCreatedRecords((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...persisted.filter((p) => !seen.has(p.id))];
        });
        if (createdSessions.length > 0) {
          onPartialCreated?.(createdSessions.map((s) => ({ id: s.id!, name: s.title })));
        }
      }

      const failureDetail =
        res.error ||
        failedSessions.map((s) => `${s.time}: ${s.error || 'Failed'}`).join('; ') ||
        'Failed to create event runsheets.';
      const errorMsg =
        createdSessions.length > 0
          ? `Created ${createdSessions.length} session${createdSessions.length === 1 ? '' : 's'}, but failed: ${failureDetail}`
          : failureDetail;
      setStatus({ type: 'error', message: errorMsg });
      toast.error(errorMsg);
    } catch (err) {
      if (!mountedRef.current) return;
      const errorMsg = err instanceof Error ? err.message : 'Failed to create event runsheets.';
      setStatus({ type: 'error', message: errorMsg });
      toast.error(errorMsg);
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <div className="max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-1 text-xl font-bold text-slate-900">Create Special Event</h2>
      <p className="mb-4 text-xs text-slate-500">
        Create one or more runsheet sessions for a conference, prayer night, or non-Sunday event.
      </p>

      {campuses.length === 0 && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800"
        >
          You are not authorized to create special events for any campus.
        </div>
      )}

      {status.type === 'success' && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
          {status.message}
        </div>
      )}

      {status.type === 'error' && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800"
        >
          {status.message}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="event-campus-select"
              className="mb-1 block text-sm font-semibold text-slate-700"
            >
              Campus
            </label>
            <select
              id="event-campus-select"
              required
              disabled={campuses.length === 0 || status.type === 'loading'}
              value={campus}
              onChange={(e) => {
                const nextCampus = e.target.value as RunsheetCampusCode;
                setCampus(nextCampus);
                if (!dateTouched) {
                  setDate(getCampusTodayIso(nextCampus));
                }
                setMatches([]);
                setHasSearched(false);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            >
              {campuses.length === 0 && (
                <option value="" disabled>
                  No Authorized Campuses
                </option>
              )}
              {campuses.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="event-date-input"
              className="mb-1 block text-sm font-semibold text-slate-700"
            >
              Date
            </label>
            <input
              id="event-date-input"
              type="date"
              required
              disabled={campuses.length === 0 || status.type === 'loading'}
              value={date}
              onChange={(e) => {
                setDateTouched(true);
                setDate(e.target.value);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="event-title-input"
            className="mb-1 block text-sm font-semibold text-slate-700"
          >
            Event Title
          </label>
          <input
            id="event-title-input"
            type="text"
            required
            disabled={campuses.length === 0 || status.type === 'loading'}
            placeholder="e.g., Good Friday Service, Prayer Night"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
          />
          {firstTitleError && (
            <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
              {firstTitleError}
            </p>
          )}
        </div>

        <EventMatchList
          matches={campusMatches}
          isLoading={isSearching}
          hasSearched={hasSearched}
          error={searchError}
          onOpenSession={(channelId) => onOpenExisting?.(channelId)}
          onUseMatch={handleUseMatch}
        />

        <div>
          <label
            htmlFor="event-venue-input"
            className="mb-1 block text-sm font-semibold text-slate-700"
          >
            Venue <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="event-venue-input"
            type="text"
            disabled={campuses.length === 0 || status.type === 'loading'}
            placeholder="e.g., Crowne Plaza, Main Auditorium"
            value={venue}
            onChange={(e) => setVenue(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-700">Session Times</span>
            <button
              type="button"
              onClick={handleAddSession}
              disabled={
                campuses.length === 0 ||
                sessionTimes.length >= MAX_SESSIONS ||
                status.type === 'loading'
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <HiPlus className="h-3.5 w-3.5" />
              <span>Add session</span>
            </button>
          </div>

          <div className="space-y-2">
            {sessionChecks.map((check, idx) => {
              const showInvalid = check.rawTime.trim().length > 0 && !check.parsed;
              return (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Session ${idx + 1} time`}
                      required
                      disabled={campuses.length === 0 || status.type === 'loading'}
                      placeholder="e.g., 9AM, 11:30AM, 7PM"
                      value={check.rawTime}
                      onChange={(e) => handleUpdateSessionTime(idx, e.target.value)}
                      className={`flex-1 rounded-lg border px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:bg-slate-100 ${
                        showInvalid
                          ? 'border-rose-300 bg-rose-50 focus:border-rose-500'
                          : check.duplicateId !== null
                            ? 'border-amber-300 bg-amber-50/60 focus:border-amber-500'
                            : 'border-slate-300 bg-white focus:border-blue-600'
                      }`}
                    />
                    {check.duplicateId !== null && onOpenExisting && (
                      <button
                        type="button"
                        onClick={() => onOpenExisting(check.duplicateId!)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer shrink-0"
                      >
                        <span>Exists · Open</span>
                        <HiArrowRight className="h-3 w-3" />
                      </button>
                    )}
                    {sessionTimes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSession(idx)}
                        aria-label={`Remove session ${idx + 1}`}
                        disabled={status.type === 'loading'}
                        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 cursor-pointer disabled:opacity-50"
                      >
                        <HiXMark className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {showInvalid && (
                    <p className="text-xs font-medium text-rose-600">
                      Enter a valid time such as 9AM, 11:30AM, or 19:00.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={copyFromFirst}
              disabled={campuses.length === 0 || status.type === 'loading'}
              onChange={(e) => setCopyFromFirst(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
            />
            <div className="text-xs">
              <span className="font-semibold text-slate-800">
                Copy the first session&apos;s program
              </span>
              <p className="mt-0.5 text-slate-500">
                When creating multiple sessions, later sessions copy the first session&apos;s program instead of the campus template.
              </p>
            </div>
          </label>
        </div>

        {allSessionsDuplicate && (
          <div
            role="status"
            data-testid="duplicate-event-notice"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900"
          >
            Every session already has a runsheet. Open an existing session above or add a new session time.
          </div>
        )}

        <div className="mt-2 flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={status.type === 'loading'}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="flex flex-1 items-center justify-center rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 focus:outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            {status.type === 'loading'
              ? 'Creating…'
              : newSessionCount > 1
                ? `Create ${newSessionCount} Runsheets`
                : 'Create Runsheet'}
          </button>
        </div>
      </form>
    </div>
  );
}
