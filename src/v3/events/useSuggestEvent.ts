'use client';

import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { getCampusTodayIso, normalizeSessionTime, type EventMatch } from '@/lib/runsheetEvents';
import type { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import type { suggestEvent, SuggestEventResult } from '@/server-actions/eventSuggestions';
import { MAX_EVENT_SESSIONS } from './useCreateEventForm';

const SEARCH_DEBOUNCE_MS = 250;
export const SUGGEST_FAILED = 'Could not send the suggestion. Please try again.';

/** The server actions the suggest form calls. Passed in, so V3 fixtures and tests can supply fakes. */
export interface SuggestEventActions {
  searchEvents: typeof rockSearchEvents;
  suggestEvent: typeof suggestEvent;
}

export function confirmationMessage(result: SuggestEventResult, campus: string, fallbackTitle: string): string {
  const label = `"${result.suggestion?.title ?? fallbackTitle}"`;
  return result.existing
    ? `${label} is already awaiting review by ${campus} editors. The session times and venue you just entered were not added.`
    : `Suggestion sent. ${campus} editors will review ${label}.`;
}

export type SendState =
  | { type: 'idle' }
  | { type: 'sending' }
  | { type: 'done'; message: string }
  | { type: 'error'; message: string };

function useMounted() {
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return mountedRef;
}

/**
 * One-click suggest for a Rock occurrence that has sessions without a runsheet. sessionTimes is
 * empty when no session has a usable time, and the button should then not render.
 */
export function useSuggestMatch(match: EventMatch, send: SuggestEventActions['suggestEvent']) {
  const pending = match.sessions.filter((s) => !s.hasRunsheet);
  const sessionTimes = pending
    .map((s) => s.normalizedTime || s.time)
    .filter((t) => Boolean(normalizeSessionTime(t)));
  const scheduleId = pending.find((s) => s.scheduleId != null)?.scheduleId;

  const [state, setState] = useState<SendState>({ type: 'idle' });
  const sendingRef = useRef(false);
  const mountedRef = useMounted();

  const suggest = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setState({ type: 'sending' });
    try {
      const result = await send({
        campus: match.campus,
        title: match.title,
        date: match.date,
        sessionTimes,
        venue: match.venue ?? undefined,
        source: 'rock',
        sourceRef: scheduleId != null ? String(scheduleId) : undefined,
      });
      if (!mountedRef.current) return;
      setState(
        result.success
          ? { type: 'done', message: confirmationMessage(result, match.campus, match.title) }
          : { type: 'error', message: result.error || SUGGEST_FAILED },
      );
    } catch {
      if (mountedRef.current) setState({ type: 'error', message: SUGGEST_FAILED });
    } finally {
      sendingRef.current = false;
    }
  };

  return { sessionTimes, state, suggest };
}

export function parseSessionTimes(raw: string): { times: string[]; invalid: string | null } {
  const parts = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const invalid = parts.find((t) => !normalizeSessionTime(t)) ?? null;
  return { times: parts, invalid };
}

/** Field values a fixture may start from. A given date counts as picked, so the event search runs. */
export interface SuggestEventInitialValues {
  title?: string;
  date?: string;
  timesText?: string;
  venue?: string;
}

/**
 * State, live event search and submit for the viewer suggest form. The classic SuggestEventForm
 * and the V3 form render it; behaviour lives only here.
 */
export function useSuggestEventForm({
  campuses,
  homeCampus = null,
  actions,
  initial,
}: {
  campuses: RunsheetCampusCode[];
  homeCampus?: RunsheetCampusCode | null;
  actions: SuggestEventActions;
  initial?: SuggestEventInitialValues;
}) {
  const initialCampus: RunsheetCampusCode | '' =
    homeCampus && campuses.includes(homeCampus) ? homeCampus : campuses[0] ?? '';
  const [campus, setCampus] = useState<RunsheetCampusCode | ''>(initialCampus);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [date, setDate] = useState(() => initial?.date ?? (initialCampus ? getCampusTodayIso(initialCampus) : ''));
  const [dateTouched, setDateTouched] = useState(Boolean(initial?.date));
  const [timesText, setTimesText] = useState(initial?.timesText ?? '');
  const [venue, setVenue] = useState(initial?.venue ?? '');
  const [send, setSend] = useState<SendState>({ type: 'idle' });

  const [matches, setMatches] = useState<EventMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRequestIdRef = useRef(0);
  const sendingRef = useRef(false);
  const mountedRef = useMounted();
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => {
    const trimmedTitle = title.trim();
    if (!campus || !(trimmedTitle.length > 0 || (dateTouched && date))) {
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
    const timer = setTimeout(async () => {
      try {
        const res = await actionsRef.current.searchEvents({ campus, query: trimmedTitle, date: date || undefined });
        if (searchRequestIdRef.current !== reqId) return;
        setMatches(res.success ? res.matches || [] : []);
        setSearchError(res.success ? null : res.error || 'Could not search events.');
      } catch (err) {
        if (searchRequestIdRef.current !== reqId) return;
        setMatches([]);
        setSearchError(err instanceof Error ? err.message : 'Could not search events.');
      } finally {
        if (searchRequestIdRef.current === reqId) {
          setHasSearched(true);
          setIsSearching(false);
        }
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [campus, title, date, dateTouched]);

  const parsed = useMemo(() => parseSessionTimes(timesText), [timesText]);
  const tooManySessions = parsed.times.length > MAX_EVENT_SESSIONS;
  const canSubmit =
    send.type !== 'sending' &&
    Boolean(campus) &&
    title.trim().length > 0 &&
    Boolean(date) &&
    parsed.times.length > 0 &&
    !parsed.invalid &&
    !tooManySessions;

  const changeCampus = (next: RunsheetCampusCode) => {
    setCampus(next);
    setMatches([]);
    setHasSearched(false);
  };

  const changeDate = (value: string) => {
    setDateTouched(true);
    setDate(value);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !campus || sendingRef.current) return;
    sendingRef.current = true;
    setSend({ type: 'sending' });
    try {
      const result = await actionsRef.current.suggestEvent({
        campus,
        title: title.trim(),
        date,
        sessionTimes: parsed.times,
        venue: venue.trim() || undefined,
        source: 'runsheet',
      });
      if (!mountedRef.current) return;
      if (result.success) {
        setSend({ type: 'done', message: confirmationMessage(result, campus, title.trim()) });
        setTitle('');
        setTimesText('');
        setVenue('');
      } else {
        setSend({ type: 'error', message: result.error || SUGGEST_FAILED });
      }
    } catch {
      if (mountedRef.current) setSend({ type: 'error', message: SUGGEST_FAILED });
    } finally {
      sendingRef.current = false;
    }
  };

  return {
    campus,
    title,
    setTitle,
    date,
    timesText,
    setTimesText,
    venue,
    setVenue,
    send,
    matches,
    isSearching,
    hasSearched,
    searchError,
    parsed,
    tooManySessions,
    canSubmit,
    changeCampus,
    changeDate,
    submit,
  };
}
