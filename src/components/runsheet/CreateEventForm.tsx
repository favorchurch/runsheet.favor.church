'use client';

import React from 'react';
import { HiArrowRight, HiPlus, HiXMark } from 'react-icons/hi2';
import toast from 'react-hot-toast';
import { allowedEventCampuses } from '@/lib/eventPermissions';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import { useCreateEventForm, type CreateEventFormProps } from '@/v3/events/useCreateEventForm';
import { EventMatchList } from './EventMatchList';

export { allowedEventCampuses };
export type { CreateEventFormProps };

const ACTIONS = { searchEvents: rockSearchEvents, createEventRunsheets: rockCreateEventRunsheets };
const NOTIFY = { success: (message: string) => toast.success(message), error: (message: string) => toast.error(message) };

/** The classic special event create form on /create. Its V3 counterpart is V3CreateEventForm. */
export function CreateEventForm({
  runsheetCampuses,
  homeCampus = null,
  onCreated,
  onPartialCreated,
  onOpenExisting,
  onCancel,
}: CreateEventFormProps) {
  const form = useCreateEventForm({
    runsheetCampuses,
    homeCampus,
    onCreated,
    onPartialCreated,
    actions: ACTIONS,
    notify: NOTIFY,
  });
  const {
    campuses,
    campus,
    title,
    date,
    venue,
    sessionTimes,
    copyFromFirst,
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
  } = form;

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

      <form onSubmit={form.submit} className="flex flex-col gap-4">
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
              onChange={(e) => form.changeCampus(e.target.value as RunsheetCampusCode)}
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
              onChange={(e) => form.changeDate(e.target.value)}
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
            onChange={(e) => form.setTitle(e.target.value)}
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
          onUseMatch={form.applyMatch}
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
            onChange={(e) => form.setVenue(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-700">Session Times</span>
            <button
              type="button"
              onClick={form.addSession}
              disabled={!form.canAddSession}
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
                      onChange={(e) => form.updateSessionTime(idx, e.target.value)}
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
                        onClick={() => form.removeSession(idx)}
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
              onChange={(e) => form.setCopyFromFirst(e.target.checked)}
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
