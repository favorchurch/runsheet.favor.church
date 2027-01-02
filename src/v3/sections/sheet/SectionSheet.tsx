'use client';

/**
 * Convert to section, and Section timing: one sheet (runsheet 255, DESIGN.md A4 and A5). It opens on the
 * set time the row has, says the total and what moves before anything is stored, and has its own Cancel
 * and Save in its foot, as the editor has. Cancel goes the same way as the close button. Save stores that
 * one change at once (`save`); a failed or unanswered Save keeps the sheet and what was typed, and Try
 * again sends the same request key, so nothing is stored twice. Its rules are in sections.css, which
 * workspace.css brings.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { SectionChange } from '@/lib/v3/sections/change/types';
import { CheckRow } from '@/v3/actions/CheckRow';
import { useLeaveGuard } from '@/v3/draft/leave/useLeaveGuard';
import { LeaveDialog } from '@/v3/draft/ui/LeaveDialog';
import { SaveFailedNote } from '@/v3/draft/ui/editorParts';
import { getPending } from '@/v3/draft/leave/guard';
import { newOpId } from '@/v3/offline/draft';
import { isAppOutdated } from '@/v3/recovery/appUpdate';
import { Button, Dialog, SegmentedSwitch, Stepper, TextField } from '@/v3/ui';
import { formatClock } from '@/v3/workspace/model';
import { editForm, evaluate, formValues, openForm, rowsUnder, shareHint, sheetTitle, type SheetForm, type SheetMode, type SheetStart, type TimingKind } from './model';

/** What a Save of the sheet came to. `unanswered`: no answer came, so Rock may hold the change. */
export type SheetAnswer = { status: 'saved' } | { status: 'failed'; unanswered: boolean; message?: string };

export interface SectionSheetProps {
  /** The rows the runsheet holds, stored ones only, with their planned times. */
  rows: readonly PlanActivity[];
  id: number;
  mode: SheetMode;
  /** The runsheet's start, in minutes past midnight. */
  serviceStart: number;
  /** A fixture's choice of what the sheet opens with. */
  start?: SheetStart;
  /** Offline: Save is off. */
  offline?: boolean;
  /** The change goes into a draft that has its own Save: the button reads Done and works offline. */
  drafting?: boolean;
  /** The rows' minutes are shown, not changed: the sheet of an unsaved section sets its own time only. */
  fixedMinutes?: boolean;
  /** Stores the change. Called again with the same `key` after a failure that left it open. */
  save: (change: SectionChange, key: string) => Promise<SheetAnswer>;
  onClose: () => void;
}

const OPTIONS: Array<{ value: TimingKind; label: string }> = [
  { value: 'none', label: 'No set time' },
  { value: 'end', label: 'Ends at' },
  { value: 'length', label: 'Length' },
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function SectionSheet({ rows: liveRows, id, mode, serviceStart, start, offline: disconnected = false, drafting = false, fixedMinutes = false, save, onClose }: SectionSheetProps) {
  const offline = disconnected && !drafting;
  // The sheet works over the rows as it opened on them: a change is sent against what the person saw, so one
  // someone else makes meanwhile is answered as a conflict and never written over.
  const [rows] = useState(() => liveRows);
  const [initial] = useState(() => openForm(rows, id, mode, serviceStart, start));
  const [form, setForm] = useState<SheetForm>(initial);
  const [phase, setPhase] = useState<'idle' | 'saving' | 'failed'>('idle');
  const [unanswered, setUnanswered] = useState(false);
  const [message, setMessage] = useState<string | undefined>();
  const attempt = useRef<{ key: string; change: SectionChange } | null>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  // The checkbox's look, where the page has not brought it already (the offline shell).
  useEffect(() => void import('./styles').catch(() => undefined), []);

  // Ticking the next heading's box changes how many rows are listed above it: it stays in view (issue 566).
  const nextRef = useRef<HTMLDivElement>(null);
  const shownSplit = useRef(form.split);
  useLayoutEffect(() => {
    if (shownSplit.current === form.split) return;
    shownSplit.current = form.split;
    nextRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [form.split]);

  const result = useMemo(() => evaluate(rows, id, mode, serviceStart, form), [rows, id, mode, serviceStart, form]);
  const { row, under, breakAt, closed } = result;
  const index = rows.findIndex((one) => one.id === id);
  const following = rows[index + 1 + rowsUnder(rows, index).length];
  const set = (patch: Partial<SheetForm>) => setForm((was) => editForm(rows, id, mode, serviceStart, was, patch));
  const dirty = !same(formValues(form), formValues(initial));
  const saving = phase === 'saving';

  /** Sends the change once: a failure that was not answered sends the same change again under the same key. */
  const press = async (): Promise<boolean> => {
    if (saving || offline) return false;
    const current = unanswered ? attempt.current?.change : result.change;
    if (!current || (!unanswered && (result.badRows || result.badEnd || result.badLength || result.badNext))) return false;
    if (!attempt.current || (!unanswered && !same(attempt.current.change, current))) attempt.current = { key: newOpId(), change: current };
    setPhase('saving');
    const answer = await save(attempt.current.change, attempt.current.key);
    if (answer.status === 'saved') {
      attempt.current = null;
      setPhase('idle');
      return true;
    }
    setUnanswered(answer.unanswered);
    setMessage(answer.message);
    setPhase('failed');
    return false;
  };

  const guard = useLeaveGuard({
    dirty,
    save: press,
    discard: onClose,
    dialog: (question) => (
      <LeaveDialog open count={1} activity={row.titleText} saving={question.saving || saving} onKeep={question.keepEditing} onDiscard={question.discard} onSave={question.save} />
    ),
  });
  /**
   * X, Escape, the scrim and Back: asks first when something was changed here. The draft is not asked about.
   * The question waits for a Back to end: an editor's entry under this sheet would have the guard take that
   * same step as the answer.
   */
  const close = () => (dirty ? void window.setTimeout(() => guard.askOwn(onClose), 0) : onClose());

  // Cmd or Ctrl+S is this sheet's while it is open: an editor under it must not save its draft instead.
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      event.stopPropagation();
      if (!getPending()) void pressRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const blocked = offline || result.badRows || result.badEnd || result.badLength || result.badNext || !result.canSave;
  const label = saving ? 'Saving' : phase === 'failed' && !isAppOutdated() ? 'Try again' : drafting ? 'Done' : mode === 'convert' ? 'Convert to section' : 'Save';
  const lead: ReactNode = result.badRows || result.badEnd || result.badLength ? null : <b>{result.off}</b>;
  const footSay = offline ? 'You are offline. Save needs a connection.' : result.say;

  return (
    <>
      {guard.dialog}
      <Dialog
        open
        onClose={close}
        title={sheetTitle(mode)}
        initialFocusRef={selectedRef}
        canClose={!saving}
        footer={
          <>
            {phase === 'failed' ? (
              <div className="v3-sec-fail">
                <SaveFailedNote />
                {message ? <p className="v3-small v3-muted">{message}</p> : null}
              </div>
            ) : null}
            <p className="v3-sec-sum" role="status" data-warn={result.warn || result.badRows || undefined}>
              {lead}
              {footSay}
            </p>
            <Button disabled={saving} onClick={close}>
              Cancel
            </Button>
            <Button variant="primary" busy={saving} busyLabel="Saving" disabled={blocked} onClick={() => void press()}>
              {label}
            </Button>
          </>
        }
      >
        <fieldset className="v3-sec-body" disabled={saving || unanswered} data-sheet-body>
          <p className="v3-sec-name">
            {row.titleText || 'Untitled'}
            <span>{result.startClock}</span>
          </p>
          <div className="v3-sec-time">
            <SegmentedSwitch<TimingKind> label="Section time" value={form.kind} onChange={(kind) => set({ kind })} options={OPTIONS} selectedRef={selectedRef} />
            {form.kind === 'end' ? (
              <TextField label="Ends at" type="time" value={form.at} onChange={(event) => set({ at: event.target.value })} error={result.badEnd ? `Enter a time after ${result.startClock}.` : undefined} />
            ) : null}
            {form.kind === 'length' ? (
              <>
                <Stepper label="Length" min={1} value={lengthOf(form.length)} onChange={(minutes) => set({ length: String(minutes) })} />
                {result.badLength ? <p className="v3-err">Enter minutes, like 20.</p> : null}
              </>
            ) : null}
          </div>
          {under.length > 0 ? (
            <>
              <p className="v3-sec-cap" id={listId}>
                {under.length} {under.length === 1 ? 'activity' : 'activities'}, to {closed ? breakAt!.titleText : (following?.titleText ?? 'the end of the runsheet')}
              </p>
              <ul className="v3-sec-rows" aria-labelledby={listId}>
                {under.map((one) => {
                  const bad = result.parsed.get(one.id) === null;
                  return (
                    <li key={one.id}>
                      <span className="v3-sec-at">{formatClock(serviceStart + (result.starts.get(one.id) ?? 0))}</span>
                      <label htmlFor={listId + one.id}>{one.titleText}</label>
                      <span className="v3-sec-min">
                        <input
                          id={listId + one.id}
                          className="v3-inp"
                          inputMode="numeric"
                          value={form.minutes[one.id] ?? ''}
                          aria-invalid={bad || undefined}
                          disabled={fixedMinutes}
                          onFocus={(event) => event.target.select()}
                          onChange={(event) => set({ minutes: { ...form.minutes, [one.id]: event.target.value } })}
                        />{' '}
                        min
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="v3-sec-cap">No activities under it yet.</p>
          )}
          {breakAt ? (
            <div ref={nextRef} className="v3-sec-next">
              <CheckRow
                checked={form.split}
                onChange={(split) => set({ split })}
                hint={form.split ? undefined : `Without it, ${row.titleText} runs to ${following?.titleText ?? 'the end of the runsheet'}.`}
              >
                Start the next section at {breakAt.titleText}
              </CheckRow>
              {form.split ? (
                <TextField label="Name of the next section" value={form.nextTitle} onFocus={(event) => event.target.select()} onChange={(event) => set({ nextTitle: event.target.value })} error={result.badNext ? 'Enter a name.' : undefined} />
              ) : null}
            </div>
          ) : null}
          {mode === 'convert' && row.durationMinutes > 0 ? <p className="v3-sec-hint">{shareHint(rows, id)}</p> : null}
        </fieldset>
      </Dialog>
    </>
  );
}

const lengthOf = (text: string): number => Math.max(1, Math.round(Number(text.replace(/:.*/, '')) || 1));
