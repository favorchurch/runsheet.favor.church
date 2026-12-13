'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HiCheckCircle, HiLightBulb } from 'react-icons/hi2';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { getCampusTodayIso, normalizeSessionTime, type EventMatch } from '@/lib/runsheetEvents';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { suggestEvent, type SuggestEventResult } from '@/server-actions/eventSuggestions';
import { EventMatchList } from './EventMatchList';

const SEARCH_DEBOUNCE_MS = 250;
const MAX_SESSIONS = 12;
const SUGGEST_FAILED = 'Could not send the suggestion. Please try again.';

function confirmationMessage(result: SuggestEventResult, campus: string, fallbackTitle: string): string {
  const label = `"${result.suggestion?.title ?? fallbackTitle}"`;
  return result.existing
    ? `${label} is already awaiting review by ${campus} editors. The session times and venue you just entered were not added.`
    : `Suggestion sent. ${campus} editors will review ${label}.`;
}

type SendState =
  | { type: 'idle' }
  | { type: 'sending' }
  | { type: 'done'; message: string }
  | { type: 'error'; message: string };

export interface SuggestEventButtonProps {
  /** A Rock event occurrence from the event search. */
  match: EventMatch;
}

/**
 * One-click "Suggest this event" for a Rock occurrence that has sessions
 * without a runsheet. Renders nothing when no session has a usable time.
 */
export function SuggestEventButton({ match }: SuggestEventButtonProps) {
  const pending = match.sessions.filter((s) => !s.hasRunsheet);
  const sessionTimes = pending
    .map((s) => s.normalizedTime || s.time)
    .filter((t) => Boolean(normalizeSessionTime(t)));
  const scheduleId = pending.find((s) => s.scheduleId != null)?.scheduleId;

  const [state, setState] = useState<SendState>({ type: 'idle' });
  const sendingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (sessionTimes.length === 0) return null;

  const handleClick = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setState({ type: 'sending' });
    try {
      const result = await suggestEvent({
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

  if (state.type === 'done') {
    return (
      <p
        role="status"
        className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 max-w-xs"
      >
        <HiCheckCircle className="h-4 w-4 shrink-0" />
        <span>{state.message}</span>
      </p>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1 shrink-0">
      <button
        type="button"
        onClick={handleClick}
        disabled={state.type === 'sending'}
        aria-label={`Suggest this event: ${match.title}`}
        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <HiLightBulb className="h-3.5 w-3.5" />
        <span>{state.type === 'sending' ? 'Sending…' : 'Suggest this event'}</span>
      </button>
      {state.type === 'error' && (
        <p role="alert" className="text-xs font-medium text-rose-600 max-w-xs text-right">
          {state.message}
        </p>
      )}
    </div>
  );
}

export interface SuggestEventFormProps {
  /** Campuses the viewer may suggest for. */
  campuses: RunsheetCampusCode[];
  homeCampus?: RunsheetCampusCode | null;
  onOpenSession: (channelId: number) => void;
}

function parseSessionTimes(raw: string): { times: string[]; invalid: string | null } {
  const parts = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const invalid = parts.find((t) => !normalizeSessionTime(t)) ?? null;
  return { times: parts, invalid };
}

/**
 * Event search plus a typed suggestion form for viewers. Matching Rock events
 * carry their own "Suggest this event" button; existing runsheets open.
 */
export function SuggestEventForm({ campuses, homeCampus = null, onOpenSession }: SuggestEventFormProps) {
  const initialCampus: RunsheetCampusCode | '' =
    homeCampus && campuses.includes(homeCampus) ? homeCampus : campuses[0] ?? '';
  const [campus, setCampus] = useState<RunsheetCampusCode | ''>(initialCampus);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => (initialCampus ? getCampusTodayIso(initialCampus) : ''));
  const [dateTouched, setDateTouched] = useState(false);
  const [timesText, setTimesText] = useState('');
  const [venue, setVenue] = useState('');
  const [send, setSend] = useState<SendState>({ type: 'idle' });

  const [matches, setMatches] = useState<EventMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRequestIdRef = useRef(0);
  const sendingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
        const res = await rockSearchEvents({ campus, query: trimmedTitle, date: date || undefined });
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
  const tooManySessions = parsed.times.length > MAX_SESSIONS;
  const canSubmit =
    send.type !== 'sending' &&
    Boolean(campus) &&
    title.trim().length > 0 &&
    Boolean(date) &&
    parsed.times.length > 0 &&
    !parsed.invalid &&
    !tooManySessions;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !campus || sendingRef.current) return;
    sendingRef.current = true;
    setSend({ type: 'sending' });
    try {
      const result = await suggestEvent({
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

  const fieldClass =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none';

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="suggest-event-form"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3"
    >
      <p className="text-xs text-slate-600">
        Can&apos;t find an event? Search for it, or tell your campus editors about it and they will set up the runsheet.
      </p>

      {send.type === 'done' && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
          {send.message}
        </p>
      )}
      {send.type === 'error' && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">
          {send.message}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {campuses.length > 1 && (
          <div>
            <label htmlFor="suggest-campus" className="mb-1 block text-sm font-semibold text-slate-700">
              Campus
            </label>
            <select
              id="suggest-campus"
              value={campus}
              onChange={(e) => {
                setCampus(e.target.value as RunsheetCampusCode);
                setMatches([]);
                setHasSearched(false);
              }}
              className={fieldClass}
            >
              {campuses.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label htmlFor="suggest-date" className="mb-1 block text-sm font-semibold text-slate-700">
            Date
          </label>
          <input
            id="suggest-date"
            type="date"
            value={date}
            onChange={(e) => {
              setDateTouched(true);
              setDate(e.target.value);
            }}
            className={fieldClass}
          />
        </div>
      </div>

      <div>
        <label htmlFor="suggest-title" className="mb-1 block text-sm font-semibold text-slate-700">
          Event title
        </label>
        <input
          id="suggest-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., Good Friday Service, Prayer Night"
          className={fieldClass}
        />
      </div>

      <EventMatchList
        matches={matches}
        isLoading={isSearching}
        hasSearched={hasSearched}
        error={searchError}
        onOpenSession={(channelId) => onOpenSession(channelId)}
        renderSuggest={(match) => <SuggestEventButton match={match} />}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="suggest-times" className="mb-1 block text-sm font-semibold text-slate-700">
            Session times
          </label>
          <input
            id="suggest-times"
            type="text"
            value={timesText}
            onChange={(e) => setTimesText(e.target.value)}
            placeholder="e.g., 9AM, 11:30AM, 7PM"
            className={fieldClass}
          />
          {parsed.invalid && (
            <p className="mt-1 text-xs font-medium text-rose-600">
              &quot;{parsed.invalid}&quot; is not a valid time. Use something like 9AM, 11:30AM, or 19:00.
            </p>
          )}
          {tooManySessions && (
            <p className="mt-1 text-xs font-medium text-rose-600">An event can have at most {MAX_SESSIONS} sessions.</p>
          )}
        </div>
        <div>
          <label htmlFor="suggest-venue" className="mb-1 block text-sm font-semibold text-slate-700">
            Venue <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="suggest-venue"
            type="text"
            value={venue}
            onChange={(e) => setVenue(e.target.value)}
            placeholder="e.g., Main Auditorium"
            className={fieldClass}
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={!canSubmit}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        >
          <HiLightBulb className="h-4 w-4" />
          <span>{send.type === 'sending' ? 'Sending…' : 'Suggest this event'}</span>
        </button>
      </div>
    </form>
  );
}
