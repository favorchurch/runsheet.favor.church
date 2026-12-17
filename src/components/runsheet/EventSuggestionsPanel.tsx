'use client';

import React, { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { HiCalendarDays, HiCheck, HiClock, HiMapPin, HiXMark } from 'react-icons/hi2';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { formatWordyDate } from '@/lib/growRunsheets';
import { listEventSuggestions, resolveEventSuggestion } from '@/server-actions/eventSuggestions';
import { useEventSuggestions } from '@/v3/events/useEventSuggestions';

const ACTIONS = { listEventSuggestions, resolveEventSuggestion };
const NOTIFY = { success: (message: string) => toast.success(message), error: (message: string) => toast.error(message) };

export interface EventSuggestionsPanelProps {
  /** Campuses the signed-in editor may review. Empty renders nothing. */
  campuses: RunsheetCampusCode[];
  /** An accept created (or found) runsheets: open the first session. */
  onAccepted?: (channelId: number) => void;
  onLoaded?: () => void;
}

/**
 * Pending event suggestions for the campuses this editor may review. Renders
 * nothing while loading, when the store is unavailable, or when none are pending.
 * The classic view; its V3 counterpart is V3EventSuggestionsPanel.
 */
export function EventSuggestionsPanel({ campuses, onAccepted, onLoaded }: EventSuggestionsPanelProps) {
  const { suggestions, busyId, rowErrors, resolve } = useEventSuggestions({
    campuses,
    onAccepted,
    actions: ACTIONS,
    notify: NOTIFY,
  });
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (suggestions.length > 0 && sectionRef.current) onLoaded?.();
  }, [suggestions, onLoaded]);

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
