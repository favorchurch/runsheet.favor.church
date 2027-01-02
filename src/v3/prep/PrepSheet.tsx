'use client';

/**
 * The prep start sheet (issue 543, part D): one time, its own Cancel and Save, and what the change does said before
 * it is saved. It is made over the start the person saw, so what someone else saves meanwhile is asked about (M3).
 * What was typed stays through a failed Save, a clash, a lost connection and a reload (M2, M4).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { prepRefusal } from '@/lib/v3/prep/model';
import type { ChangePrepStartResult, ReadPrepStartResult, StoredPrepStart } from '@/server-actions/v3/prep/types';
import { getPending, holdScroll, keepEditing } from '@/v3/draft/leave/guard';
import { useLeaveGuard } from '@/v3/draft/leave/useLeaveGuard';
import { LeaveDialog } from '@/v3/draft/ui/LeaveDialog';
import { isAppOutdated, OUTDATED_CHANGE, reportActionError } from '@/v3/recovery/appUpdate';
import { Button, Dialog, Note, TextField } from '@/v3/ui';
import { NoOverlayEntry, useOverlayHistory } from '@/v3/ui/overlayHistory';
import { atEvent, fromInput, leadWords, moveBetween, plannedEnd, prepDay, shownClock, spanWords, toInput, type PrepTimes } from './model';
import { isUnconfirmed, MAY_BE_SAVED, MAY_BE_SAVED_RELOAD, type PrepClash, type PrepSheetStart } from './types';

type Saved = Extract<ChangePrepStartResult, { status: 'saved' }>;
/** The start the change is made over. `stored` is unread until Rock has answered. */
interface Base {
  start: number;
  stored?: StoredPrepStart;
}

const NOT_SAVED = 'Could not save the prep start.';
const NOTHING_CHANGED = 'Nothing was changed. Try again.';
const NOT_READ = 'The runsheet could not be read. Try again.';
const NOT_READ_RELOAD = 'The runsheet could not be read. Reload the page first.';

export interface PrepSheetProps {
  /** The start and the rows as they are as the sheet opens. */
  start: number;
  rows: readonly PlanActivity[];
  times: PrepTimes;
  /** "BNE": names the clock typed on, where it is not the runsheet's own. */
  code?: string;
  /** The service is running. */
  live: boolean;
  offline: boolean;
  read: () => Promise<ReadPrepStartResult>;
  /** Rejects when no answer came. */
  save: (start: string, baseValue: StoredPrepStart) => Promise<ChangePrepStartResult>;
  initial?: PrepSheetStart;
  /** Told of what is typed and not saved, to keep it on the device, and null when there is none. */
  onTyped: (typed: string | null, over: number) => void;
  /** Rock holds another start than the plan on screen. */
  onStart: (start: number) => void;
  onSaved: (result: Saved, moved: number) => void;
  /** `unsure`: Rock may hold what was typed. */
  onCancel: (typed: string | null, unsure: boolean) => void;
  onClose: () => void;
}

export function PrepSheet(props: PrepSheetProps) {
  const { times, code, live, offline, initial, onClose } = props;
  const { event, shift } = times;
  // The rows it opened over: what is said stays about what the person saw.
  const [rows] = useState(() => props.rows);
  const [base, setBase] = useState<Base>({ start: props.start });
  const [value, setValue] = useState(initial?.typed ?? toInput(props.start + shift));
  const [saving, setSaving] = useState(initial?.pose === 'saving');
  const [error, setError] = useState<string | null>(initial?.pose === 'failed' ? NOTHING_CHANGED : null);
  const [clash, setClash] = useState<PrepClash | null>(initial?.clash ?? null);
  const field = useRef<HTMLInputElement | null>(null);

  const next = fromInput(value, shift);
  const moved = next === null ? 0 : moveBetween(base.start, next, event);
  const dirty = value !== toInput(base.start + shift);
  const clock = (minutes: number) => shownClock(minutes, times);
  // The classic editor stores starts this sheet does not: such a one is shown as it is until the time is changed.
  const refusal = dirty && next !== null && event !== null ? prepRefusal(next, event, clock(event)) : null;
  const canSave = next !== null && refusal === null && moved !== 0 && clash === null && !offline;

  const unsure = error === MAY_BE_SAVED || error === MAY_BE_SAVED_RELOAD;
  /** A Save from this sheet is still not known to be stored or not. */
  const maybeStored = useRef(false);
  const latest = useRef({ ...props, base, dirty, next });
  latest.current = { ...props, base, dirty, next };

  useEffect(() => latest.current.onTyped(dirty ? value : null, base.start), [dirty, value, base.start]);

  /** Rock holds another start than the one the change is made over: both show, unless it is what was typed. */
  const meet = useCallback(
    (found: Base, by: string | null) => {
      const now = latest.current;
      if (now.next === null || moveBetween(found.start, now.next, event) !== 0) return setClash({ by, ...found });
      setBase(found);
      now.onStart(found.start);
    },
    [event],
  );

  /** Rock's start, as the one the change is made over. Null when it is another one than the person saw, or unread. */
  const readBase = useCallback(async (): Promise<{ base: Base } | { failed: string } | null> => {
    const held = await latest.current.read().catch((error) => {
      reportActionError(error);
      return null;
    });
    if (held?.status !== 'ready') return { failed: held?.status === 'failed' ? held.error : isAppOutdated() ? NOT_READ_RELOAD : NOT_READ };
    const now = latest.current;
    // Read by an earlier call, or picked in a clash, meanwhile.
    if (now.base.stored !== undefined) return { base: now.base };
    const found: Base = { start: held.startMinutes, stored: held.stored };
    if (moveBetween(now.base.start, found.start, event) === 0) {
      setBase(found);
      return { base: found };
    }
    if (now.dirty) {
      meet(found, null);
      return null;
    }
    // Nothing typed yet: the sheet reads what Rock holds.
    setBase(found);
    setValue(toInput(found.start + shift));
    now.onStart(found.start);
    return null;
  }, [event, shift, meet]);

  // Asked for as the sheet opens, and again when the connection is back.
  const unread = base.stored === undefined && clash === null && initial?.pose === undefined;
  useEffect(() => {
    if (unread && !offline) void readBase();
  }, [unread, offline, readBase]);

  const save = async (): Promise<boolean> => {
    if (saving || !canSave || next === null) return false;
    setSaving(true);
    setError(null);
    try {
      let over = base;
      if (over.stored === undefined) {
        const answer = await readBase();
        if (!answer) return false;
        if ('failed' in answer) {
          setError(answer.failed);
          return false;
        }
        over = answer.base;
      }
      const result = await props.save(toInput(next), over.stored ?? null).catch(() => null);
      if (!result) {
        maybeStored.current = true;
        setError(MAY_BE_SAVED);
        return false;
      }
      if (result.status === 'saved') {
        props.onSaved(result, moved);
        return true;
      }
      if (result.status === 'conflict') {
        maybeStored.current = false;
        meet({ start: result.theirs.startMinutes, stored: result.theirs.stored }, result.by?.displayName ?? null);
        return false;
      }
      if (isUnconfirmed(result.error)) maybeStored.current = true;
      if (result.error === OUTDATED_CHANGE && maybeStored.current) setError(MAY_BE_SAVED_RELOAD);
      else setError(isUnconfirmed(result.error) ? MAY_BE_SAVED : result.error === NOT_SAVED ? NOTHING_CHANGED : result.error);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const guard = useLeaveGuard({
    dirty,
    save,
    discard: () => {
      latest.current.onTyped(null, base.start);
      onClose();
    },
    dialog: (question) => (
      <LeaveDialog
        open
        count={1}
        copy={{ title: 'Save the prep start?', body: unsure ? error! : `${next === null ? 'The new time' : clock(next)} is not stored yet, and nobody else sees it.` }}
        canSave={canSave}
        saving={question.saving || saving}
        onKeep={question.keepEditing}
        onDiscard={question.discard}
        onSave={question.save}
      />
    ),
  });
  const asking = guard.dialog !== null;

  /** X, Escape and the scrim: asks first when a time was typed. An editor under this sheet is not asked about. */
  const close = () => {
    if (dirty) guard.askOwn(onClose);
    else onClose();
  };
  // Back asks too, and the sheet keeps its place in the history meanwhile. The question waits for the step to end:
  // the guard would take that same step for its answer (see canClose in useCardsDraft).
  useOverlayHistory(true, onClose, {
    canClose: () => {
      if (saving) return false;
      if (!dirty) return true;
      if (getPending()) keepEditing();
      else {
        holdScroll();
        window.setTimeout(() => guard.askOwn(onClose), 0);
      }
      return false;
    },
  });
  useEffect(() => {
    if (initial?.pose === 'asking') guard.askOwn(onClose);
    // A fixture's state, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cmd or Ctrl+S is this sheet's while it is open.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (key: KeyboardEvent) => {
      if (!(key.metaKey || key.ctrlKey) || key.altKey || key.shiftKey || key.key.toLowerCase() !== 's') return;
      key.preventDefault();
      key.stopPropagation();
      if (!getPending()) void saveRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const keepMine = () => {
    if (!clash) return;
    setBase({ start: clash.start, stored: clash.stored });
    props.onStart(clash.start);
    setClash(null);
    field.current?.focus();
  };
  const takeTheirs = () => {
    if (!clash) return;
    props.onTyped(null, clash.start);
    props.onStart(clash.start);
    onClose();
  };

  const day = next === null ? null : prepDay(next, times);
  const lead = next === null ? '' : leadWords(next, times);
  const by = clash?.by?.trim();

  return (
    <>
      {guard.dialog}
      <div className="v3-prep-sheet" data-asking={asking || undefined}>
        <NoOverlayEntry.Provider value>
          <Dialog
            open
            canClose={!saving}
            onClose={close}
            title="Prep start time"
            initialFocusRef={field}
            footer={
              <>
                <Button
                  disabled={saving}
                  onClick={() => {
                    props.onTyped(null, base.start);
                    props.onCancel(dirty ? value : null, unsure);
                  }}
                >
                  Cancel
                </Button>
                <Button variant="primary" busy={saving} busyLabel="Saving" disabled={!canSave} onClick={() => void save()}>
                  {error && !isAppOutdated() ? 'Try again' : 'Save'}
                </Button>
              </>
            }
          >
            {error ? (
              <div role="alert" className="v3-prep-note">
                <Note tone="bad">
                  {unsure ? null : (
                    <>
                      <b>{NOT_SAVED}</b>{' '}
                    </>
                  )}
                  {error}
                </Note>
              </div>
            ) : null}
            {clash ? (
              <div role="alert" className="v3-prep-note">
                <Note tone="warn">
                  <b>
                    {by || 'Someone else'} saved {clock(clash.start)} while this was open.
                  </b>{' '}
                  Yours{next === null ? '' : `, ${clock(next)},`} is not saved.
                  <span className="v3-prep-pick">
                    <Button onClick={keepMine}>Keep mine</Button>
                    <Button onClick={takeTheirs}>Use {by ? `${by.split(/\s+/)[0]}’s` : 'theirs'}</Button>
                  </span>
                </Note>
              </div>
            ) : null}
            <div
              ref={(el) => {
                field.current = el?.querySelector('input') ?? null;
              }}
              onKeyDown={(key) => {
                if (key.key !== 'Enter') return;
                key.preventDefault();
                void save();
              }}
            >
              <TextField
                label={code ? `Prep starts, ${code} time` : 'Prep starts'}
                type="time"
                value={value}
                disabled={saving}
                error={next === null ? 'Enter a time.' : (refusal ?? undefined)}
                onChange={(change) => setValue(change.target.value)}
              />
            </div>
            {code && next !== null ? <p className="v3-prep-mnl">{shownClock(next, { shift: 0 })} MNL</p> : null}
            <dl className="v3-prep-what" aria-live="polite">
              {next !== null && refusal === null ? (
                <>
                  {event !== null ? (
                    <div>
                      <dt>Prep</dt>
                      <dd>
                        {day ? `On ${day}, ` : ''}
                        {moveBetween(next, event, event) === 0 ? `No prep time, ${lead}` : lead}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Activities</dt>
                    <dd>
                      {moved === 0 ? (
                        'Stay where they are'
                      ) : (
                        <b>
                          All move {spanWords(Math.abs(moved))} {moved > 0 ? 'later' : 'earlier'}
                        </b>
                      )}
                      . Lengths stay the same.
                    </dd>
                  </div>
                  {event !== null && rows.length > 0 ? (
                    <div>
                      <dt>At {clock(event)}</dt>
                      <dd>{atEvent(rows, next, event) ?? 'No activity'}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Planned end</dt>
                    <dd>{clock(plannedEnd(rows, next))}</dd>
                  </div>
                </>
              ) : null}
            </dl>
            {offline ? <Note tone="warn">You are offline. Save needs a connection.</Note> : null}
            {live ? <Note tone="warn">This service is live. Everyone sees the new times when you save.</Note> : null}
          </Dialog>
        </NoOverlayEntry.Provider>
      </div>
    </>
  );
}
