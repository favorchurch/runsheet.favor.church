'use client';

import { type ComponentProps, type FormEvent, useRef, useState } from 'react';
import { ALL_CAMPUSES, RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { MAX_ONE_OFF_SESSIONS, ONE_OFF_CAMPUS_CLOCK, planOneOffSessions } from '@/lib/oneOffRunsheet';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { CreateRunsheetForm } from './CreateRunsheetForm';
import { ExistingRunsheetsSection, normalizeRunsheetTitle, useExistingRunsheetLookup, type ExistingRunsheetLookupProps } from './ExistingRunsheetsSection';

const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none';
const linkClass = 'font-semibold text-blue-800 underline underline-offset-2 disabled:opacity-50';
type Outcome = { title: string; id?: number; status: 'created' | 'setup-unconfirmed' | 'existing' | 'failed' };

interface OneOffProps extends ExistingRunsheetLookupProps {
  campuses: RunsheetCampusCode[];
  onCancel?: () => void;
  onSavingChange: (saving: boolean) => void;
  onSessionsCreated?: () => void;
}

function CreateOneOffRunsheetForm({ campuses, onCancel, onSavingChange, onSessionsCreated, ...lookup }: OneOffProps) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [campus, setCampus] = useState(campuses[0]);
  const [times, setTimes] = useState([{ id: 0, value: '' }]);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const nextTimeId = useRef(1);
  const allowedCampus = campuses.includes(campus) ? campus : campuses[0];

  const matched = useExistingRunsheetLookup(date, allowedCampus || null, lookup);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || !allowedCampus || (lookup.lookupDateScoped && matched.loading)) return;

    const planned = planOneOffSessions(name, allowedCampus, date, times.map((time) => time.value));
    if (!planned.sessions) {
      setError(planned.error);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    onSavingChange(true);
    setError('');
    setOutcomes([]);
    const results: Outcome[] = [];
    try {
      for (const { title } of planned.sessions) {
        const normalized = normalizeRunsheetTitle(title);
        const known = matched.channels.find((channel) => normalizeRunsheetTitle(channel.name) === normalized);
        if (known) {
          results.push({ title, id: known.id, status: 'existing' });
          continue;
        }

        try {
          // Use the same authorized creator as scheduled runsheets. This creates
          // only a Runsheet ContentChannel, not a Schedule or an external event.
          const saved = await rockCreateServiceRunsheet(title, 13, undefined, { skipIfExists: true });
          results.push(saved.success && saved.id
            ? {
              title,
              id: saved.id,
              status: saved.skipped ? 'existing' : saved.setupUnconfirmed ? 'setup-unconfirmed' : 'created',
            }
            : { title, status: 'failed' });
        } catch {
          // A retry checks the canonical title even if an earlier response was lost.
          results.push({ title, status: 'failed' });
        }
      }
    } finally {
      setOutcomes(results);
      setSaving(false);
      savingRef.current = false;
      onSavingChange(false);
      if (results.some(({ status }) => status === 'created' || status === 'setup-unconfirmed')) onSessionsCreated?.();
    }
  }

  return (
    <div className="max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-1 text-xl font-bold text-slate-900">Create one-off event runsheets</h2>
      <p className="mb-4 text-sm text-slate-600">
        Create a runsheet for each session using the campus clock. This does not create a Rock schedule or RSVP event.
      </p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <fieldset disabled={saving} className="space-y-4 disabled:opacity-70">
          <label className="block text-sm font-semibold text-slate-800">
            Event name
            <input className={inputClass} value={name} maxLength={120} required onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block text-sm font-semibold text-slate-800">
            Campus and time zone
            <select
              className={inputClass}
              value={allowedCampus || ''}
              onChange={(event) => setCampus(event.target.value as RunsheetCampusCode)}
              required
            >
              {campuses.map((code) => <option key={code} value={code}>{ONE_OFF_CAMPUS_CLOCK[code]}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold text-slate-800">
            Event date
            <input className={inputClass} type="date" value={date} required onChange={(event) => setDate(event.target.value)} />
          </label>
          <div className="space-y-2">
            {times.map(({ id, value }, index) => (
              <div key={id} className="flex flex-wrap items-end gap-2">
                <label className="min-w-[10rem] flex-1 text-sm font-semibold text-slate-800">
                  Session {index + 1} start time
                  <input
                    className={inputClass}
                    type="time"
                    value={value}
                    required
                    onChange={(event) => setTimes((current) =>
                      current.map((time) => time.id === id ? { ...time, value: event.target.value } : time),
                    )}
                  />
                </label>
                {times.length > 1 && (
                  <button
                    className="px-2 py-2 text-sm font-medium text-slate-700 underline"
                    type="button"
                    aria-label={`Remove session ${index + 1}`}
                    onClick={() => setTimes((current) => current.filter((time) => time.id !== id))}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className={linkClass}
              disabled={times.length >= MAX_ONE_OFF_SESSIONS}
              onClick={() => {
                const id = nextTimeId.current++;
                setTimes((current) => [...current, { id, value: '' }]);
              }}
            >
              Add another session
            </button>
          </div>
        </fieldset>

        {date && <ExistingRunsheetsSection {...lookup} existingChannels={matched.channels} existingChannelsLoading={matched.loading} existingChannelsFailed={matched.failed} date={date} campus={allowedCampus || null} disabled={saving} />}
        {error && <p role="alert" className="text-sm font-semibold text-rose-800">{error}</p>}
        {outcomes.length > 0 && (
          <section aria-label="Session results" aria-live="polite" className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
            {outcomes.some(({ status }) => status === 'failed') && (
              <p className="font-semibold text-rose-800">Some sessions could not be saved. Retry to reuse sessions whose titles already exist.</p>
            )}
            {outcomes.some(({ status }) => status === 'setup-unconfirmed' || status === 'existing') && (
              <p className="text-slate-600">
                Open sessions with unconfirmed setup to check their contents. Retrying will not overwrite an existing runsheet.
              </p>
            )}
            <ul className="space-y-2">
              {outcomes.map(({ title, id, status }) => (
                <li key={title}>
                  <span className="font-semibold text-slate-800">
                    {status === 'created' ? 'Created: ' :
                      status === 'setup-unconfirmed' ? 'Created, setup unconfirmed: ' :
                        status === 'existing' ? 'Already exists (setup not checked): ' : 'Could not save: '}
                  </span>
                  {id && lookup.onOpenExisting ? (
                    <button
                      type="button"
                      className={`break-words text-left ${linkClass}`}
                      onClick={() => lookup.onOpenExisting?.(id)}
                    >
                      Open {title}
                    </button>
                  ) : title}
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="flex gap-3">
          <button type="button" onClick={onCancel} disabled={saving} className="flex-1 rounded-lg border px-3 py-2 text-sm font-semibold text-slate-800">Cancel</button>
          <button type="submit" disabled={saving || !allowedCampus || (lookup.lookupDateScoped && matched.loading)} className="flex-1 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? 'Saving sessions…' : 'Create or reuse runsheets'}
          </button>
        </div>
      </form>
    </div>
  );
}

type PanelProps = ComponentProps<typeof CreateRunsheetForm> & {
  onOneOffSessionsCreated?: () => void;
  onOneOffSavingChange?: (saving: boolean) => void;
};

export function CreateRunsheetPanel({ onOneOffSessionsCreated, onOneOffSavingChange, ...props }: PanelProps) {
  const campuses = props.runsheetCampuses?.includes(ALL_CAMPUSES)
    ? RUNSHEET_CAMPUS_CODES
    : RUNSHEET_CAMPUS_CODES.filter((code) => props.runsheetCampuses?.includes(code));
  const canCreateOneOff = !props.growOnly && campuses.length > 0;
  const [oneOff, setOneOff] = useState(false);
  const [saving, setSaving] = useState(false);

  // No switch during writes: the active form owns its mutation and should stay mounted.
  return (
    <>
      {canCreateOneOff && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Runsheet creation method">
          <button type="button" aria-pressed={!oneOff} disabled={saving} className={linkClass} onClick={() => setOneOff(false)}>Rock schedule</button>
          <button type="button" aria-pressed={oneOff} disabled={saving} className={linkClass} onClick={() => setOneOff(true)}>One-off event</button>
        </div>
      )}
      {oneOff && canCreateOneOff
        ? <CreateOneOffRunsheetForm
          {...props}
          campuses={campuses}
          onSavingChange={(inProgress) => {
            setSaving(inProgress);
            onOneOffSavingChange?.(inProgress);
          }}
          onSessionsCreated={onOneOffSessionsCreated}
        />
        : <CreateRunsheetForm {...props} onSavingChange={setSaving} />}
    </>
  );
}
