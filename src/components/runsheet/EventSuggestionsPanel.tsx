'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { HiCalendarDays, HiCheck, HiClock, HiMapPin, HiXMark } from 'react-icons/hi2';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { EventSuggestion } from '@/lib/eventSuggestions';
import { formatWordyDate } from '@/lib/growRunsheets';
import {
  listEventSuggestions,
  resolveEventSuggestion,
  type ResolveEventSuggestionResult,
} from '@/server-actions/eventSuggestions';

export interface EventSuggestionsPanelProps {
  /** Campuses the signed-in editor may review. Empty renders nothing. */
  campuses: RunsheetCampusCode[];
  /** An accept created (or found) runsheets: open the first session. */
  onAccepted?: (channelId: number) => void;
  onLoaded?: () => void;
}

function byDateThenCreated(a: EventSuggestion, b: EventSuggestion): number {
  return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
}

function firstSessionId(result: ResolveEventSuggestionResult): number | null {
  const created = result.sessions?.find((s) => typeof s.id === 'number')?.id;
  return created ?? result.suggestion?.createdRunsheetIds[0] ?? null;
}

/**
 * Pending event suggestions for the campuses this editor may review. Renders
 * nothing while loading, when the store is unavailable, or when none are pending.
 */
export function EventSuggestionsPanel({ campuses, onAccepted, onLoaded }: EventSuggestionsPanelProps) {
  const [suggestions, setSuggestions] = useState<EventSuggestion[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const loadIdRef = useRef(0);
  const campusKey = campuses.join(',');
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (suggestions.length > 0 && sectionRef.current) onLoaded?.();
  }, [suggestions, onLoaded]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    const list = campusKey ? (campusKey.split(',') as RunsheetCampusCode[]) : [];
    const results = await Promise.all(
      list.map((campus) => listEventSuggestions({ campus }).catch(() => null)),
    );
    if (!mountedRef.current || loadIdRef.current !== loadId) return;
    // A campus whose list failed is simply left out.
    setSuggestions(results.flatMap((r) => (r?.success ? r.suggestions : [])).sort(byDateThenCreated));
    setRowErrors({});
  }, [campusKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = (id: string) => setSuggestions((prev) => prev.filter((s) => s.id !== id));
  const setRowError = (id: string, message: string) => setRowErrors((prev) => ({ ...prev, [id]: message }));

  const resolve = async (suggestion: EventSuggestion, action: 'accept' | 'dismiss') => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(suggestion.id);
    setRowErrors((prev) => {
      const { [suggestion.id]: _cleared, ...rest } = prev;
      return rest;
    });
    try {
      const result = await resolveEventSuggestion({ id: suggestion.id, action });
      if (!mountedRef.current) return;

      if (result.success) {
        remove(suggestion.id);
        if (action === 'dismiss') {
          toast.success(`Dismissed "${suggestion.title}".`);
          return;
        }
        toast.success(
          result.alreadyResolved ? `"${suggestion.title}" was already accepted.` : `Created runsheets for "${suggestion.title}".`,
        );
        const channelId = firstSessionId(result);
        if (channelId != null) onAccepted?.(channelId);
        return;
      }

      const message = result.error || 'Could not update this suggestion. Please try again.';
      if (result.alreadyResolved || result.suggestion?.status === 'dismissed') {
        // No longer reviewable here: drop it and pick up any newer pending one.
        remove(suggestion.id);
        toast.error(message);
        void load();
      } else {
        setRowError(suggestion.id, message);
      }
    } catch {
      if (mountedRef.current) setRowError(suggestion.id, 'Could not update this suggestion. Please try again.');
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyId(null);
    }
  };

  if (suggestions.length === 0) return null;

  return (
    <section
      ref={sectionRef}
      aria-label="Pending event suggestions"
      data-testid="event-suggestions-panel"
      className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-3"
    >
      <h2 className="text-sm font-bold text-slate-900">
        Suggested events <span className="text-slate-500 font-semibold">({suggestions.length})</span>
      </h2>
      <ul className="space-y-2">
        {suggestions.map((suggestion) => {
          const busy = busyId === suggestion.id;
          const formattedDate = /^\d{4}-\d{2}-\d{2}$/.test(suggestion.date)
            ? formatWordyDate(suggestion.date)
            : suggestion.date;
          return (
            <li
              key={suggestion.id}
              data-testid={`event-suggestion-${suggestion.id}`}
              className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-900 break-words">{suggestion.title}</span>
                    <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                      {suggestion.campus}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <HiCalendarDays className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>{formattedDate}</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <HiClock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>{suggestion.sessions.join(', ')}</span>
                    </span>
                    {suggestion.venue && (
                      <span className="inline-flex items-center gap-1">
                        <HiMapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>{suggestion.venue}</span>
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => resolve(suggestion, 'dismiss')}
                    disabled={busyId !== null}
                    aria-label={`Dismiss ${suggestion.title}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <HiXMark className="h-3.5 w-3.5" />
                    <span>Dismiss</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => resolve(suggestion, 'accept')}
                    disabled={busyId !== null}
                    aria-label={`Accept ${suggestion.title}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <HiCheck className="h-3.5 w-3.5" />
                    <span>{busy ? 'Working…' : 'Accept'}</span>
                  </button>
                </div>
              </div>
              {rowErrors[suggestion.id] && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {rowErrors[suggestion.id]}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
