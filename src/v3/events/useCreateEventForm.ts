'use client';

import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { allowedEventCampuses } from '@/lib/eventPermissions';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import {
  buildEventSessionTitle,
  findDuplicateSession,
  getCampusTodayIso,
  normalizeSessionTime,
  type EventMatch,
} from '@/lib/runsheetEvents';
import type { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import type { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import type { RunsheetDetails } from '@/types/Runsheet';
import type { RockRosterAssignmentsResult } from '@/server-actions/rockGetRosterAssignments';
import type { Notify } from './notify';

export const MAX_EVENT_SESSIONS = 12;
const SEARCH_DEBOUNCE_MS = 250;

/** The server actions the create form calls. Passed in, so V3 fixtures and tests can supply fakes. */
export interface CreateEventActions {
  searchEvents: typeof rockSearchEvents;
  createEventRunsheets: typeof rockCreateEventRunsheets;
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

/** Field values a fixture may start from. A given date counts as picked, so the event search runs. */
export interface CreateEventInitialValues {
  campus?: RunsheetCampusCode;
  title?: string;
  date?: string;
  venue?: string;
  sessionTimes?: string[];
}

export type CreateEventStatus = {
  type: 'idle' | 'loading' | 'success' | 'error';
  message?: string;
};

/**
 * State, live event search, duplicate checks and submit for the special event create form. The
 * classic CreateEventForm and the V3 form render it; behaviour lives only here.
 */
export function useCreateEventForm({
  runsheetCampuses,
  homeCampus = null,
  onCreated,
  onPartialCreated,
  actions,
  notify,
  initial,
}: Pick<CreateEventFormProps, 'runsheetCampuses' | 'homeCampus' | 'onCreated' | 'onPartialCreated'> & {
  actions: CreateEventActions;
  notify?: Notify;
  initial?: CreateEventInitialValues;
}) {
  const campuses = useMemo(() => allowedEventCampuses(runsheetCampuses), [runsheetCampuses]);
  const initialCampus: RunsheetCampusCode | '' =
    initial?.campus && campuses.includes(initial.campus)
      ? initial.campus
      : homeCampus && campuses.includes(homeCampus)
        ? homeCampus
        : campuses[0] ?? '';

  const [campus, setCampus] = useState<RunsheetCampusCode | ''>(initialCampus);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [date, setDate] = useState<string>(() =>
    initial?.date ?? (initialCampus ? getCampusTodayIso(initialCampus) : ''),
  );
  const [venue, setVenue] = useState(initial?.venue ?? '');
  const [sessionTimes, setSessionTimes] = useState<string[]>(initial?.sessionTimes ?? ['9AM']);
  const [copyFromFirst, setCopyFromFirst] = useState(false);

  const [dateTouched, setDateTouched] = useState(Boolean(initial?.date));
  const [matches, setMatches] = useState<EventMatch[]>([]);
  const [locallyCreatedRecords, setLocallyCreatedRecords] = useState<
    Array<{ id: number; name: string; time?: string }>
  >([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [status, setStatus] = useState<CreateEventStatus>({ type: 'idle' });

  const searchRequestIdRef = useRef(0);
  const mountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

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
        const res = await actionsRef.current.searchEvents({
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

  const addSession = () => {
    if (sessionTimes.length >= MAX_EVENT_SESSIONS) return;
    setSessionTimes((prev) => [...prev, '']);
  };

  const updateSessionTime = (index: number, value: string) => {
    setSessionTimes((prev) => prev.map((t, i) => (i === index ? value : t)));
  };

  const removeSession = (index: number) => {
    if (sessionTimes.length <= 1) return;
    setSessionTimes((prev) => prev.filter((_, i) => i !== index));
  };

  const changeCampus = (nextCampus: RunsheetCampusCode) => {
    setCampus(nextCampus);
    if (!dateTouched) {
      setDate(getCampusTodayIso(nextCampus));
    }
    setMatches([]);
    setHasSearched(false);
  };

  const changeDate = (value: string) => {
    setDateTouched(true);
    setDate(value);
  };

  const applyMatch = (match: EventMatch) => {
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
      setSessionTimes(matchTimes.slice(0, MAX_EVENT_SESSIONS));
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !campus || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    setStatus({ type: 'loading' });
    try {
      const res = await actionsRef.current.createEventRunsheets({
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
        notify?.success(summary);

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
      notify?.error(errorMsg);
    } catch (err) {
      if (!mountedRef.current) return;
      const errorMsg = err instanceof Error ? err.message : 'Failed to create event runsheets.';
      setStatus({ type: 'error', message: errorMsg });
      notify?.error(errorMsg);
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const locked = campuses.length === 0 || status.type === 'loading';

  return {
    campuses,
    campus,
    title,
    setTitle,
    date,
    venue,
    setVenue,
    sessionTimes,
    copyFromFirst,
    setCopyFromFirst,
    campusMatches,
    isSearching,
    hasSearched,
    searchError,
    status,
    sessionChecks,
    firstTitleError,
    allSessionsDuplicate,
    newSessionCount,
    canSubmit,
    /** Fields are disabled: no campus to create for, or a create is running. */
    locked,
    canAddSession: !locked && sessionTimes.length < MAX_EVENT_SESSIONS,
    changeCampus,
    changeDate,
    addSession,
    updateSessionTime,
    removeSession,
    applyMatch,
    submit,
  };
}
