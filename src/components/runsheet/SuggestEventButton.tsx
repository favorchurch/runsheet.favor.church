'use client';

import React from 'react';
import { HiCheckCircle, HiLightBulb } from 'react-icons/hi2';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { EventMatch } from '@/lib/runsheetEvents';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { suggestEvent } from '@/server-actions/eventSuggestions';
import { MAX_EVENT_SESSIONS } from '@/v3/events/useCreateEventForm';
import { useSuggestEventForm, useSuggestMatch } from '@/v3/events/useSuggestEvent';
import { EventMatchList } from './EventMatchList';

const ACTIONS = { searchEvents: rockSearchEvents, suggestEvent };

export interface SuggestEventButtonProps {
  /** A Rock event occurrence from the event search. */
  match: EventMatch;
}

/**
 * One-click "Suggest this event" for a Rock occurrence that has sessions
 * without a runsheet. Renders nothing when no session has a usable time.
 */
export function SuggestEventButton({ match }: SuggestEventButtonProps) {
  const { sessionTimes, state, suggest } = useSuggestMatch(match, suggestEvent);

  if (sessionTimes.length === 0) return null;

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
        onClick={suggest}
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

/**
 * Event search plus a typed suggestion form for viewers. Matching Rock events
 * carry their own "Suggest this event" button; existing runsheets open.
 * The classic view; its V3 counterpart is V3SuggestEventForm.
 */
export function SuggestEventForm({ campuses, homeCampus = null, onOpenSession }: SuggestEventFormProps) {
  const form = useSuggestEventForm({ campuses, homeCampus, actions: ACTIONS });
  const { campus, title, date, timesText, venue, send, matches, isSearching, hasSearched, searchError, parsed, tooManySessions, canSubmit } = form;

  const fieldClass =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none';

  return (
    <form
      onSubmit={form.submit}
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
              onChange={(e) => form.changeCampus(e.target.value as RunsheetCampusCode)}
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
            onChange={(e) => form.changeDate(e.target.value)}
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
          onChange={(e) => form.setTitle(e.target.value)}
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
            onChange={(e) => form.setTimesText(e.target.value)}
            placeholder="e.g., 9AM, 11:30AM, 7PM"
            className={fieldClass}
          />
          {parsed.invalid && (
            <p className="mt-1 text-xs font-medium text-rose-600">
              &quot;{parsed.invalid}&quot; is not a valid time. Use something like 9AM, 11:30AM, or 19:00.
            </p>
          )}
          {tooManySessions && (
            <p className="mt-1 text-xs font-medium text-rose-600">An event can have at most {MAX_EVENT_SESSIONS} sessions.</p>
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
            onChange={(e) => form.setVenue(e.target.value)}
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
