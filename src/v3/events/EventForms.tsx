'use client';

import {
  ArrowRightIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  CheckIcon,
  ClockIcon,
  LightBulbIcon,
  MapPinIcon,
  PlusIcon,
  SparklesIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatWordyDate } from '@/lib/growRunsheets';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { EventMatch } from '@/lib/runsheetEvents';
import { Button, IconButton, Note, Select, Spinner, Tag, TextField } from '@/v3/ui';
import type { Notify } from './notify';
import {
  MAX_EVENT_SESSIONS,
  useCreateEventForm,
  type CreateEventActions,
  type CreateEventFormProps,
  type CreateEventInitialValues,
} from './useCreateEventForm';
import { useEventSuggestions, type EventSuggestionActions } from './useEventSuggestions';
import {
  useSuggestEventForm,
  useSuggestMatch,
  type SuggestEventActions,
  type SuggestEventInitialValues,
} from './useSuggestEvent';

/**
 * The #149 event forms in the Runsheet V3 design: the same hooks, fields, messages and server
 * actions as the classic forms on /create, drawn with the V3 fields, buttons and notes. Outcomes show
 * inline. An outcome followed by navigation (a create or an accept that opens the service) also goes
 * to announce, which the V3 entries point at the app-wide toaster so it survives the route change, as
 * it did when V3 mounted the classic forms. Actions come in as props, so fixtures never call the server.
 */

/** An ISO date as words, anything else as stored (the classic rule). */
const wordyDate = (date: string) => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? formatWordyDate(date) : date);

function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert">
      <Note tone="bad">{children}</Note>
    </div>
  );
}

function Done({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div role="status" data-testid={testId}>
      <Note tone="ok">{children}</Note>
    </div>
  );
}

/* ---------- matching events ---------- */

interface EventMatchesProps {
  matches: EventMatch[];
  isLoading: boolean;
  hasSearched: boolean;
  error?: string | null;
  onOpenSession: (channelId: number) => void;
  onUseMatch?: (match: EventMatch) => void;
  renderSuggest?: (match: EventMatch) => ReactNode;
}

/** The live event check under the title: existing runsheets open, Rock schedule events can be used. */
function EventMatches({ matches, isLoading, hasSearched, error, onOpenSession, onUseMatch, renderSuggest }: EventMatchesProps) {
  if (!isLoading && !error && !hasSearched) return null;
  return (
    <section aria-label="Matching events" data-testid="event-match-list" className="v3-ev-matches">
      <h3 className="v3-ev-h">
        <span>
          {isLoading ? 'Checking existing events…' : matches.length > 0 ? `Matching events (${matches.length})` : 'Event check'}
        </span>
        {isLoading ? (
          <span role="status" aria-label="Searching events">
            <Spinner />
          </span>
        ) : null}
      </h3>

      {error ? (
        <div role="alert">
          <Note tone="warn">{error}</Note>
        </div>
      ) : null}

      {!isLoading && !error && hasSearched && matches.length === 0 ? (
        <p data-testid="event-match-empty" className="v3-ev-meta">
          No existing runsheets or scheduled Rock events matched this title and date.
        </p>
      ) : null}

      {matches.length > 0 ? (
        <ul className="v3-ev-list">
          {matches.map((match) => {
            const open = match.source === 'rock' && match.sessions.some((s) => !s.hasRunsheet);
            return (
              <li key={match.key} data-testid={`event-match-${match.key}`} className="v3-ev-card">
                <div className="v3-ev-row">
                  <div className="v3-ev-main">
                    <p className="v3-ev-title">
                      <span>{match.title}</span>
                      <Tag tone={match.source === 'runsheet' ? 'ok' : 'quiet'}>
                        {match.source === 'runsheet' ? 'Runsheet' : 'Rock Schedule'}
                      </Tag>
                      <Tag tone="quiet" icon={<span aria-hidden="true" />}>{match.campus}</Tag>
                    </p>
                    <p className="v3-ev-meta">
                      <span>
                        <CalendarDaysIcon aria-hidden="true" className="v3-ic-s" />
                        {wordyDate(match.date)}
                      </span>
                      {match.venue ? (
                        <span>
                          <MapPinIcon aria-hidden="true" className="v3-ic-s" />
                          {match.venue}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  {onUseMatch && open ? (
                    <Button icon={<SparklesIcon aria-hidden="true" className="v3-ic-s" />} onClick={() => onUseMatch(match)}>
                      Use details
                    </Button>
                  ) : null}
                  {renderSuggest && open ? renderSuggest(match) : null}
                </div>
                {match.sessions.length > 0 ? (
                  <div className="v3-ev-sessions">
                    {match.sessions.map((session, idx) => {
                      const timeLabel = session.normalizedTime || session.time || 'Session';
                      if (session.hasRunsheet && session.channelId != null) {
                        const channelId = session.channelId;
                        return (
                          <Button
                            key={`${match.key}-s-${channelId}-${idx}`}
                            aria-label={`Open ${match.title} ${timeLabel}`}
                            icon={<CheckCircleIcon aria-hidden="true" className="v3-ic-s" />}
                            onClick={() => onOpenSession(channelId)}
                          >
                            Open {timeLabel}
                            <ArrowRightIcon aria-hidden="true" className="v3-ic-s" />
                          </Button>
                        );
                      }
                      return (
                        <span key={`${match.key}-r-${session.scheduleId ?? idx}-${idx}`} className="v3-ev-slot">
                          <ClockIcon aria-hidden="true" className="v3-ic-s" />
                          {timeLabel}
                          <span className="v3-hint">· No runsheet</span>
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

/* ---------- special event create ---------- */

/** Carries an outcome across the navigation that follows it. */
type Announce = (message: string) => void;

export interface V3CreateEventFormProps extends CreateEventFormProps {
  actions: CreateEventActions;
  /** Receives the create summary just before onCreated opens the new service. */
  announce?: Announce;
  /** Fixture start values. */
  initial?: CreateEventInitialValues;
}

/** Special event create inside the V3 dialog. Same fields, order and rules as the classic form. */
export function V3CreateEventForm({
  runsheetCampuses,
  homeCampus = null,
  onCreated,
  onPartialCreated,
  onOpenExisting,
  onCancel,
  actions,
  initial,
  announce,
}: V3CreateEventFormProps) {
  // The summary shows inline; when onCreated then navigates, announce carries it along.
  const summary = useRef<string | null>(null);
  const notify: Notify = { success: (message) => (summary.current = message), error: () => {} };
  const created: CreateEventFormProps['onCreated'] = onCreated
    ? (...args) => {
        if (summary.current) announce?.(summary.current);
        onCreated(...args);
      }
    : undefined;
  const form = useCreateEventForm({ runsheetCampuses, homeCampus, onCreated: created, onPartialCreated, actions, initial, notify });
  const { campuses, status, locked, sessionTimes } = form;
  const loading = status.type === 'loading';

  return (
    <div className="v3-ev-form">
      <p className="v3-ev-meta">Create one or more runsheet sessions for a conference, prayer night, or non-Sunday event.</p>

      {campuses.length === 0 ? <Alert>You are not authorized to create special events for any campus.</Alert> : null}
      {status.type === 'success' ? <Done>{status.message}</Done> : null}
      {status.type === 'error' ? <Alert>{status.message}</Alert> : null}

      <form onSubmit={form.submit} className="v3-ev-stack">
        <div className="v3-ev-pair">
          <Select
            id="event-campus-select"
            label="Campus"
            required
            disabled={locked}
            value={form.campus}
            onChange={(e) => form.changeCampus(e.target.value as RunsheetCampusCode)}
          >
            {campuses.length === 0 ? (
              <option value="" disabled>
                No Authorized Campuses
              </option>
            ) : null}
            {campuses.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </Select>
          <TextField
            id="event-date-input"
            label="Date"
            type="date"
            required
            disabled={locked}
            value={form.date}
            onChange={(e) => form.changeDate(e.target.value)}
          />
        </div>

        <TextField
          id="event-title-input"
          label="Event Title"
          type="text"
          required
          disabled={locked}
          placeholder="e.g., Good Friday Service, Prayer Night"
          value={form.title}
          onChange={(e) => form.setTitle(e.target.value)}
          error={form.firstTitleError ? <span role="alert">{form.firstTitleError}</span> : undefined}
        />

        <EventMatches
          matches={form.campusMatches}
          isLoading={form.isSearching}
          hasSearched={form.hasSearched}
          error={form.searchError}
          onOpenSession={(channelId) => onOpenExisting?.(channelId)}
          onUseMatch={form.applyMatch}
        />

        <TextField
          id="event-venue-input"
          label="Venue"
          hint="(optional)"
          type="text"
          disabled={locked}
          placeholder="e.g., Crowne Plaza, Main Auditorium"
          value={form.venue}
          onChange={(e) => form.setVenue(e.target.value)}
        />

        <fieldset className="v3-ev-times">
          <legend className="v3-lab">Session Times</legend>
          {form.sessionChecks.map((check, idx) => {
            const invalid = check.rawTime.trim().length > 0 && !check.parsed;
            return (
              <div key={idx} className="v3-ev-time">
                <TextField
                  label={`Session ${idx + 1} time`}
                  type="text"
                  required
                  disabled={locked}
                  placeholder="e.g., 9AM, 11:30AM, 7PM"
                  value={check.rawTime}
                  onChange={(e) => form.updateSessionTime(idx, e.target.value)}
                  status={check.duplicateId !== null ? <Tag tone="warn">Exists</Tag> : undefined}
                  error={invalid ? 'Enter a valid time such as 9AM, 11:30AM, or 19:00.' : undefined}
                />
                {check.duplicateId !== null && onOpenExisting ? (
                  <Button onClick={() => onOpenExisting(check.duplicateId!)}>
                    Exists · Open
                    <ArrowRightIcon aria-hidden="true" className="v3-ic-s" />
                  </Button>
                ) : null}
                {sessionTimes.length > 1 ? (
                  <IconButton
                    label={`Remove session ${idx + 1}`}
                    icon={<XMarkIcon aria-hidden="true" className="v3-ic" />}
                    disabled={loading}
                    onClick={() => form.removeSession(idx)}
                  />
                ) : null}
              </div>
            );
          })}
          <Button
            icon={<PlusIcon aria-hidden="true" className="v3-ic-s" />}
            disabled={!form.canAddSession}
            onClick={form.addSession}
          >
            Add session
          </Button>
        </fieldset>

        <label className="v3-ev-check">
          <input
            type="checkbox"
            checked={form.copyFromFirst}
            disabled={locked}
            onChange={(e) => form.setCopyFromFirst(e.target.checked)}
          />
          <span>
            <span className="v3-ev-strong">Copy the first session&apos;s program</span>
            <span className="v3-ev-meta">
              When creating multiple sessions, later sessions copy the first session&apos;s program instead of the campus
              template.
            </span>
          </span>
        </label>

        {form.allSessionsDuplicate ? (
          <div role="status" data-testid="duplicate-event-notice">
            <Note tone="warn">Every session already has a runsheet. Open an existing session above or add a new session time.</Note>
          </div>
        ) : null}

        <div className="v3-ev-actions">
          <Button onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!form.canSubmit}>
            {loading ? 'Creating…' : form.newSessionCount > 1 ? `Create ${form.newSessionCount} Runsheets` : 'Create Runsheet'}
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ---------- suggest ---------- */

function SuggestMatchButton({ match, send }: { match: EventMatch; send: SuggestEventActions['suggestEvent'] }) {
  const { sessionTimes, state, suggest } = useSuggestMatch(match, send);
  if (sessionTimes.length === 0) return null;
  if (state.type === 'done') {
    return (
      <p role="status" className="v3-ev-sent">
        <CheckCircleIcon aria-hidden="true" className="v3-ic-s" />
        <span>{state.message}</span>
      </p>
    );
  }
  return (
    <div className="v3-ev-suggest">
      <Button
        aria-label={`Suggest this event: ${match.title}`}
        icon={<LightBulbIcon aria-hidden="true" className="v3-ic-s" />}
        disabled={state.type === 'sending'}
        onClick={suggest}
      >
        {state.type === 'sending' ? 'Sending…' : 'Suggest this event'}
      </Button>
      {state.type === 'error' ? (
        <p role="alert" className="v3-err">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}

export interface V3SuggestEventFormProps {
  campuses: RunsheetCampusCode[];
  homeCampus?: RunsheetCampusCode | null;
  onOpenSession: (channelId: number) => void;
  actions: SuggestEventActions;
  /** Fixture start values. */
  initial?: SuggestEventInitialValues;
}

/** Suggest an event inside the V3 dialog. Same search, fields, order and messages as the classic form. */
export function V3SuggestEventForm({ campuses, homeCampus = null, onOpenSession, actions, initial }: V3SuggestEventFormProps) {
  const form = useSuggestEventForm({ campuses, homeCampus, actions, initial });
  const { send, parsed } = form;
  // Both messages show when both apply, as in the classic form.
  const timesErrors = [
    parsed.invalid ? `"${parsed.invalid}" is not a valid time. Use something like 9AM, 11:30AM, or 19:00.` : null,
    form.tooManySessions ? `An event can have at most ${MAX_EVENT_SESSIONS} sessions.` : null,
  ].filter(Boolean);
  const timesError = timesErrors.length > 0 ? timesErrors.join(' ') : undefined;

  return (
    <form onSubmit={form.submit} data-testid="suggest-event-form" className="v3-ev-form v3-ev-stack">
      <p className="v3-ev-meta">
        Can&apos;t find an event? Search for it, or tell your campus editors about it and they will set up the runsheet.
      </p>

      {send.type === 'done' ? <Done>{send.message}</Done> : null}
      {send.type === 'error' ? <Alert>{send.message}</Alert> : null}

      <div className="v3-ev-pair">
        {campuses.length > 1 ? (
          <Select
            id="suggest-campus"
            label="Campus"
            value={form.campus}
            onChange={(e) => form.changeCampus(e.target.value as RunsheetCampusCode)}
          >
            {campuses.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </Select>
        ) : null}
        <TextField id="suggest-date" label="Date" type="date" value={form.date} onChange={(e) => form.changeDate(e.target.value)} />
      </div>

      <TextField
        id="suggest-title"
        label="Event title"
        type="text"
        value={form.title}
        onChange={(e) => form.setTitle(e.target.value)}
        placeholder="e.g., Good Friday Service, Prayer Night"
      />

      <EventMatches
        matches={form.matches}
        isLoading={form.isSearching}
        hasSearched={form.hasSearched}
        error={form.searchError}
        onOpenSession={onOpenSession}
        renderSuggest={(match) => <SuggestMatchButton match={match} send={actions.suggestEvent} />}
      />

      <div className="v3-ev-pair">
        <TextField
          id="suggest-times"
          label="Session times"
          type="text"
          value={form.timesText}
          onChange={(e) => form.setTimesText(e.target.value)}
          placeholder="e.g., 9AM, 11:30AM, 7PM"
          error={timesError}
        />
        <TextField
          id="suggest-venue"
          label="Venue"
          hint="(optional)"
          type="text"
          value={form.venue}
          onChange={(e) => form.setVenue(e.target.value)}
          placeholder="e.g., Main Auditorium"
        />
      </div>

      <div className="v3-ev-actions">
        <Button
          type="submit"
          variant="primary"
          icon={<LightBulbIcon aria-hidden="true" className="v3-ic-s" />}
          disabled={!form.canSubmit}
        >
          {send.type === 'sending' ? 'Sending…' : 'Suggest this event'}
        </Button>
      </div>
    </form>
  );
}

/* ---------- review ---------- */

export interface V3EventSuggestionsPanelProps {
  campuses: RunsheetCampusCode[];
  onAccepted?: (channelId: number) => void;
  onLoaded?: () => void;
  actions: EventSuggestionActions;
  /** Receives the accept outcome just before onAccepted opens the created service. */
  announce?: Announce;
}

type Notice = { tone: 'ok' | 'bad'; message: string } | null;

/** Pending suggestions with accept and dismiss. The outcome shows as a note above the list. */
export function V3EventSuggestionsPanel({ campuses, onAccepted, onLoaded, actions, announce }: V3EventSuggestionsPanelProps) {
  const [notice, setNotice] = useState<Notice>(null);
  const lastSuccess = useRef<string | null>(null);
  const [notify] = useState<Notify>(() => ({
    success: (message) => {
      lastSuccess.current = message;
      setNotice({ tone: 'ok', message });
    },
    error: (message) => setNotice({ tone: 'bad', message }),
  }));
  // An accept that opens the service navigates away: announce carries its outcome along.
  const accepted = onAccepted
    ? (channelId: number) => {
        if (lastSuccess.current) announce?.(lastSuccess.current);
        onAccepted(channelId);
      }
    : undefined;
  const review = useEventSuggestions({ campuses, onAccepted: accepted, actions, notify });
  const { suggestions, busyId, rowErrors } = review;
  // A note describes the last outcome only: the next resolve clears it.
  const resolve: typeof review.resolve = (suggestion, action) => {
    if (busyId === null) setNotice(null);
    return review.resolve(suggestion, action);
  };

  useEffect(() => {
    if (suggestions.length > 0) onLoaded?.();
  }, [suggestions, onLoaded]);

  const noticeNode = notice ? (notice.tone === 'ok' ? <Done>{notice.message}</Done> : <Alert>{notice.message}</Alert>) : null;
  if (suggestions.length === 0) return noticeNode;

  return (
    <section aria-label="Pending event suggestions" data-testid="event-suggestions-panel" className="v3-ev-review">
      <h2 className="v3-ev-h">
        <span>
          Suggested events <span className="v3-hint">({suggestions.length})</span>
        </span>
      </h2>
      {noticeNode}
      <ul className="v3-ev-list">
        {suggestions.map((suggestion) => {
          const busy = busyId === suggestion.id;
          return (
            <li key={suggestion.id} data-testid={`event-suggestion-${suggestion.id}`} className="v3-ev-card">
              <div className="v3-ev-row">
                <div className="v3-ev-main">
                  <p className="v3-ev-title">
                    <span>{suggestion.title}</span>
                    <Tag tone="quiet" icon={<span aria-hidden="true" />}>{suggestion.campus}</Tag>
                  </p>
                  <p className="v3-ev-meta">
                    <span>
                      <CalendarDaysIcon aria-hidden="true" className="v3-ic-s" />
                      {wordyDate(suggestion.date)}
                    </span>
                    <span>
                      <ClockIcon aria-hidden="true" className="v3-ic-s" />
                      <span>{suggestion.sessions.join(', ')}</span>
                    </span>
                    {suggestion.venue ? (
                      <span>
                        <MapPinIcon aria-hidden="true" className="v3-ic-s" />
                        {suggestion.venue}
                      </span>
                    ) : null}
                  </p>
                </div>
                <div className="v3-ev-acts">
                  <Button
                    aria-label={`Dismiss ${suggestion.title}`}
                    icon={<XMarkIcon aria-hidden="true" className="v3-ic-s" />}
                    disabled={busyId !== null}
                    onClick={() => resolve(suggestion, 'dismiss')}
                  >
                    Dismiss
                  </Button>
                  <Button
                    variant="primary"
                    aria-label={`Accept ${suggestion.title}`}
                    icon={<CheckIcon aria-hidden="true" className="v3-ic-s" />}
                    disabled={busyId !== null}
                    onClick={() => resolve(suggestion, 'accept')}
                  >
                    {busy ? 'Working…' : 'Accept'}
                  </Button>
                </div>
              </div>
              {rowErrors[suggestion.id] ? (
                <p role="alert" className="v3-err">
                  {rowErrors[suggestion.id]}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
