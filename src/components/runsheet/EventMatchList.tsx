'use client';

import React from 'react';
import {
  HiArrowRight,
  HiCalendarDays,
  HiCheckCircle,
  HiClock,
  HiMapPin,
  HiSparkles,
} from 'react-icons/hi2';
import { formatWordyDate } from '@/lib/growRunsheets';
import type { EventMatch } from '@/lib/runsheetEvents';

export interface EventMatchListProps {
  matches: EventMatch[];
  isLoading: boolean;
  hasSearched: boolean;
  error?: string | null;
  onOpenSession: (channelId: number, channelName?: string) => void;
  onUseMatch?: (match: EventMatch) => void;
  /** Extra action for a Rock event that still has sessions without a runsheet (e.g. a viewer's suggest button). */
  renderSuggest?: (match: EventMatch) => React.ReactNode;
}

export function EventMatchList({
  matches,
  isLoading,
  hasSearched,
  error,
  onOpenSession,
  onUseMatch,
  renderSuggest,
}: EventMatchListProps) {
  if (!isLoading && !error && !hasSearched) {
    return null;
  }

  return (
    <section
      aria-label="Matching events"
      data-testid="event-match-list"
      className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
          {isLoading
            ? 'Checking existing events…'
            : matches.length > 0
              ? `Matching events (${matches.length})`
              : 'Event check'}
        </h3>
        {isLoading && (
          <span
            role="status"
            aria-label="Searching events"
            className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600"
          />
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          {error}
        </p>
      )}

      {!isLoading && !error && hasSearched && matches.length === 0 && (
        <p data-testid="event-match-empty" className="text-xs text-slate-600">
          No existing runsheets or scheduled Rock events matched this title and date.
        </p>
      )}

      {matches.length > 0 && (
        <ul className="space-y-2">
          {matches.map((match) => {
            const formattedDate = /^\d{4}-\d{2}-\d{2}$/.test(match.date)
              ? formatWordyDate(match.date)
              : match.date;
            const hasUncreatedSession = match.sessions.some((s) => !s.hasRunsheet);

            return (
              <li
                key={match.key}
                data-testid={`event-match-${match.key}`}
                className="rounded-lg border border-slate-200 bg-white p-3 shadow-2xs space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900 break-words">
                        {match.title}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-bold uppercase ${
                          match.source === 'runsheet'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-700'
                        }`}
                      >
                        {match.source === 'runsheet' ? 'Runsheet' : 'Rock Schedule'}
                      </span>
                      <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {match.campus}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <HiCalendarDays className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>{formattedDate}</span>
                      </span>
                      {match.venue && (
                        <span className="inline-flex items-center gap-1">
                          <HiMapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>{match.venue}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {onUseMatch && match.source === 'rock' && hasUncreatedSession && (
                    <button
                      type="button"
                      onClick={() => onUseMatch(match)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                    >
                      <HiSparkles className="h-3.5 w-3.5 text-amber-500" />
                      <span>Use details</span>
                    </button>
                  )}
                  {renderSuggest && match.source === 'rock' && hasUncreatedSession && renderSuggest(match)}
                </div>

                {match.sessions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {match.sessions.map((session, idx) => {
                      const timeLabel = session.normalizedTime || session.time || 'Session';
                      if (session.hasRunsheet && session.channelId != null) {
                        return (
                          <button
                            key={`${match.key}-s-${session.channelId}-${idx}`}
                            type="button"
                            onClick={() => onOpenSession(session.channelId!, session.channelName)}
                            aria-label={`Open ${match.title} ${timeLabel}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 hover:border-blue-300 transition-colors cursor-pointer"
                          >
                            <HiCheckCircle className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>Open {timeLabel}</span>
                            <HiArrowRight className="h-3 w-3 shrink-0" />
                          </button>
                        );
                      }

                      return (
                        <span
                          key={`${match.key}-r-${session.scheduleId ?? idx}-${idx}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600"
                        >
                          <HiClock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>{timeLabel}</span>
                          <span className="text-[11px] text-slate-400">· No runsheet</span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
