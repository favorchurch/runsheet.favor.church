'use client';

import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { createContext, useContext, useRef, useState } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { walkRows } from '@/lib/v3/plan/sections';
import { Button, Dialog, Note, TextField, Toast } from '@/v3/ui';
import { formatClock } from '@/v3/workspace/model';
import { atEvent, fromInput, isAfterEvent, isNightBefore, leadOf, leadWords, spanWords, toInput } from './prepModel';
import './proto543.css';

/** Issue 543 D, design mock: the runsheet's own start, apart from the event's. */
export interface PrepState {
  /** The clock the runsheet begins on, minutes past midnight, on the source clock (Manila for Global). */
  start: number;
  /** The event's start. Null: the runsheet's name has no time (a template). */
  event: number | null;
  rows: readonly PlanActivity[];
  /** May change it now: edit rights, editing on. */
  canEdit: boolean;
  offline?: boolean;
  live?: boolean;
  /** "Thu 31 Dec", the evening before, when prep falls there. */
  dayBefore?: string;
  /** A Global runsheet read outside Manila: minutes to add, and the code of the clock shown. */
  shift?: { minutes: number; code: string };
  save: (minutes: number) => Promise<string | null>;
  undo: () => void;
  /** Fixtures. */
  open?: boolean;
  typed?: string;
  busy?: boolean;
  error?: string;
  /** Someone else changed it while the sheet was open. */
  theirs?: { by: string; start: number };
  leaving?: boolean;
}

const PrepContext = createContext<{ prep: PrepState; open: () => void } | null>(null);

/** "Prep starts 8:00 AM, 1 hr before 9:00 AM": the first line of the cards, and in the bar under the table. */
export function PrepLine({ bar = false }: { bar?: boolean }) {
  const ctx = useContext(PrepContext);
  if (!ctx) return null;
  const { prep, open } = ctx;
  const clock = (m: number) => formatClock(m + (prep.shift?.minutes ?? 0));
  const label = prep.event === null ? 'Starts' : 'Prep starts';
  const time = <><span>{label}</span> <b>{clock(prep.start)}</b></>;
  const rest = prep.event === null ? null : (
    <span className="p5-prep-r">
      {isNightBefore(prep.event, prep.start) && prep.dayBefore ? 'on ' + prep.dayBefore + ', ' : ''}
      {leadWords(prep.event, prep.start, clock)}
    </span>
  );
  return (
    <div className={bar ? 'p5-prep p5-prep-bar' : 'p5-prep'}>
      {prep.canEdit && !prep.offline ? (
        <button type="button" className="p5-prep-b" onClick={open} aria-haspopup="dialog">
          {time}
          <PencilSquareIcon aria-hidden="true" className="v3-ic-s" />
        </button>
      ) : <span>{time}</span>}
      {rest}
    </div>
  );
}

function PrepSheet({ prep, onClose, onDone }: { prep: PrepState; onClose: () => void; onDone: (message: string) => void }) {
  const shift = prep.shift?.minutes ?? 0;
  const clock = (m: number) => formatClock(m + shift);
  const [value, setValue] = useState(prep.typed ?? toInput(prep.start + shift));
  const [busy, setBusy] = useState(Boolean(prep.busy));
  const [error, setError] = useState<string | null>(prep.error ?? null);
  const [leaving, setLeaving] = useState(Boolean(prep.leaving));
  const [clash, setClash] = useState(prep.theirs ?? null);
  const field = useRef<HTMLInputElement>(null);
  const typed = fromInput(value);
  const next = typed === null ? null : ((typed - shift) % 1440 + 1440) % 1440;
  const event = prep.event;
  const after = next !== null && event !== null && isAfterEvent(event, next);
  // How far everything moves: both starts measured back from the event, so midnight between them does not matter.
  const by = next === null ? 0 : event === null ? next - prep.start : leadOf(event, prep.start) - leadOf(event, next);
  const span = walkRows(prep.rows, 0).plannedEndMinutes;
  const ok = next !== null && !after && by !== 0;
  const save = async () => {
    if (busy || !ok || next === null) return;
    setBusy(true);
    setError(null);
    const failed = await prep.save(next);
    setBusy(false);
    if (failed) setError(failed);
    else onDone('Prep starts ' + clock(next) + '. Every activity moved ' + spanWords(Math.abs(by)) + (by > 0 ? ' later.' : ' earlier.'));
  };
  // Issue 542's rule for every open editor: leaving with a change asks, and never saves or drops it silently.
  const changed = value !== toInput(prep.start + shift);
  const leave = () => (changed ? setLeaving(true) : onClose());
  if (leaving) return (
    <Dialog open onClose={() => setLeaving(false)} title="Save the prep start?" footer={
      <>
        <Button variant="quiet" onClick={() => setLeaving(false)}>Keep editing</Button>
        <Button onClick={onClose}>Discard</Button>
        <Button variant="primary" disabled={!ok} onClick={() => { setLeaving(false); void save(); }}>Save</Button>
      </>
    }>
      <p>{next === null ? 'The new time' : clock(next)} is not stored yet, and nobody else sees it.</p>
    </Dialog>
  );
  const landing = next !== null && !after && event !== null ? atEvent(prep.rows, event, next) : null;
  return (
    <Dialog
      open
      canClose={!busy}
      onClose={leave}
      title="Prep start time"
      initialFocusRef={field}
      footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} busyLabel="Saving" disabled={!ok || clash !== null} onClick={() => void save()}>{error ? 'Try again' : 'Save'}</Button></>}
    >
      {error ? <div role="alert" className="v3-act-gap-b"><Note tone="bad"><b>Could not save the prep start.</b> {error}</Note></div> : null}
      {clash ? (
        <div role="alert" className="v3-act-gap-b">
          <Note tone="warn">
            <b>{clash.by} saved {clock(clash.start)} while this was open.</b> Yours{next === null ? '' : ', ' + clock(next) + ','} is not saved.
            <span className="p5-clash">
              <Button onClick={() => setClash(null)}>Keep mine</Button>
              <Button onClick={onClose}>Use {clash.by.split(' ')[0]}’s</Button>
            </span>
          </Note>
        </div>
      ) : null}
      <form className="p5-prep-f" onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (clash === null) void save(); } }} ref={(form) => { field.current = form?.querySelector('input') ?? null; }}>
        <TextField
          label={prep.shift ? 'Prep starts, ' + prep.shift.code + ' time' : 'Prep starts'}
          type="time"
          value={value}
          disabled={busy}
          error={next === null ? 'Enter a time.' : after ? 'Prep starts before the service, ' + clock(event!) + ', or together with it.' : undefined}
          onChange={(e) => setValue(e.target.value)}
        />
      </form>
      {prep.shift && next !== null ? <p className="p5-mnl">{formatClock(next)} MNL</p> : null}
      <dl className="p5-prep-what" aria-live="polite">
        {next !== null && !after ? (
          <>
            {event !== null ? <div><dt>Prep</dt><dd>{isNightBefore(event, next) && prep.dayBefore ? 'On ' + prep.dayBefore + ', ' : ''}{leadOf(event, next) === 0 ? 'No prep time, ' + leadWords(event, next, clock) : leadWords(event, next, clock)}</dd></div> : null}
            <div><dt>Activities</dt><dd>{by === 0 ? 'Stay where they are' : <b>All move {spanWords(Math.abs(by))} {by > 0 ? 'later' : 'earlier'}</b>}. Lengths stay the same.</dd></div>
            {landing ? <div><dt>At {clock(event!)}</dt><dd>{landing}</dd></div> : null}
            <div><dt>Planned end</dt><dd>{clock(next + span)}</dd></div>
          </>
        ) : null}
      </dl>
      {prep.live ? <Note tone="warn">This service is live. Everyone sees the new times when you save.</Note> : null}
    </Dialog>
  );
}

export function PrepProvider({ prep, children }: { prep: PrepState | null; children: React.ReactNode }) {
  const [open, setOpen] = useState(Boolean(prep?.open));
  const [toast, setToast] = useState<string | null>(null);
  if (!prep) return <>{children}</>;
  return (
    <PrepContext.Provider value={{ prep, open: () => { setToast(null); setOpen(true); } }}>
      {children}
      {open ? <PrepSheet prep={prep} onClose={() => setOpen(false)} onDone={(message) => { setOpen(false); setToast(message); }} /> : null}
      {toast ? <Toast action={<button type="button" className="v3-ws-toast-act" onClick={() => { prep.undo(); setToast(null); }}>Undo</button>}>{toast}</Toast> : null}
    </PrepContext.Provider>
  );
}
