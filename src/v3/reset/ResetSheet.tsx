'use client';

import { ArrowPathIcon, ArrowUturnLeftIcon, Square2StackIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { ResetFacts } from '@/lib/v3/reset/types';
import { askToLeave } from '@/v3/draft/leave/guard';
import { Button, Dialog, Note, Spinner, Toast } from '@/v3/ui';
import type { ResetController, ResetSheetState, SheetNote } from './controller';
import { SinceList } from './SinceList';
import { useResetSnapshot } from './useReset';
import { activities, putBackLine, templateLine } from './words';

const TOAST_MS = 10_000;

const GAP = { display: 'grid', gap: 'var(--s3)' } as const;
const CARD = { display: 'flex', alignItems: 'center', gap: 'var(--s3)', padding: 'var(--s3) var(--s4)', margin: 0, border: 'var(--hair) solid var(--rule)', borderRadius: 'var(--r2)', background: 'var(--surface)' } as const;
const CARD_SUB = { display: 'block', fontSize: 'var(--t-s)' } as const;
const WHAT = { margin: 0 } as const;
const WHAT_ROW = { display: 'grid', gridTemplateColumns: 'calc(var(--s7) + var(--s6)) minmax(0, 1fr)', gap: 'var(--s2)', padding: 'var(--s1) 0' } as const;
const PLAIN = { margin: 0 } as const;
const WRAP = { overflowWrap: 'anywhere' } as const;

function Said({ note }: { note: SheetNote }) {
  return (
    <div role="alert">
      <Note tone={note.tone}>
        <b>{note.lead}</b>
        {note.rest ? ` ${note.rest}` : ''}
      </Note>
    </div>
  );
}

const Reading = () => (
  <p className="v3-muted" role="status" style={PLAIN}>
    <Spinner /> Reading the runsheet
  </p>
);

function Facts({ facts, live, now }: { facts: ResetFacts; live: boolean; now?: Date }) {
  const { template, editing, blocked } = facts;
  return (
    <>
      {editing ? (
        <Note tone="warn">
          <b>
            {editing.name} is editing{editing.activity ? ` ${editing.activity}` : ''}.
          </b>{' '}
          Reset when they are done.
        </Note>
      ) : null}
      {blocked ? (
        <Note tone="warn">
          <div style={WRAP}>
            <b>{blocked.activity} could not be put back later, so this runsheet cannot be reset.</b> {blocked.reason}
          </div>
        </Note>
      ) : null}
      {live ? <Note tone="warn">This service is live. Everyone sees the change at once.</Note> : null}
      <p style={CARD}>
        <Square2StackIcon aria-hidden="true" className="v3-ic" />
        <span style={WRAP}>
          <b>{template.name}</b>
          <span className="v3-muted" style={CARD_SUB}>
            {templateLine(template, now)}
          </span>
        </span>
      </p>
      <dl style={WHAT}>
        <div style={WHAT_ROW}>
          <dt className="v3-muted">Replaced</dt>
          <dd style={PLAIN}>{facts.activityCount === 0 ? 'Nothing, this runsheet is empty' : `${facts.activityCount === 1 ? 'The' : 'All'} ${activities(facts.activityCount)}, with ${facts.activityCount === 1 ? 'its' : 'their'} people, songs and notes`}</dd>
        </div>
        <div style={WHAT_ROW}>
          <dt className="v3-muted">Kept</dt>
          <dd style={PLAIN}>Start time, key roles, roster and preacher notes</dd>
        </div>
      </dl>
      <p className="v3-muted" style={PLAIN}>
        You can undo this from version history.
      </p>
    </>
  );
}

const icon = (Icon: typeof ArrowPathIcon) => <Icon aria-hidden="true" className="v3-ic" />;

/**
 * The one sheet of Reset to template (issue 309, A3 and A5) and the message after it. It stays the same dialog from
 * the question to the end, so the page under it never shows through between two states.
 */
export function ResetSheet({ reset, live, now }: { reset: ResetController; live: boolean; /** Fixtures: a fixed clock. */ now?: Date }) {
  const { sheet, toast, running } = useResetSnapshot(reset);
  const body = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(reset.clearToast, TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [reset, toast]);

  // The button that had the focus can go, or go off, with the state it belonged to.
  const reached = sheet && `${sheet.kind}.${'busy' in sheet && sheet.busy}`;
  useEffect(() => {
    const active = document.activeElement;
    const dialog = body.current?.closest('[role="dialog"]');
    if (!reached || !dialog) return;
    if (!active || !dialog.contains(active) || (active instanceof HTMLButtonElement && active.disabled)) (first.current?.disabled === false ? first.current : (dialog as HTMLElement)).focus();
  }, [reached]);

  const { title, content, footer } = parts(sheet, reset, { live, now }, first);
  return (
    <>
      <Dialog open={sheet !== null} onClose={reset.close} title={title} canClose={!running} closeOnScrim={!running} initialFocusRef={first} footer={footer}>
        <div ref={body} style={GAP}>
          {content}
        </div>
      </Dialog>
      {toast ? (
        <Toast
          action={
            toast.undo === undefined ? undefined : (
              // Unsaved changes stand on activities that would go: they are saved or discarded first.
              <button type="button" className="v3-ws-toast-act" onClick={() => askToLeave(() => void reset.undo())}>
                Undo
              </button>
            )
          }
        >
          {toast.message}
        </Toast>
      ) : null}
    </>
  );
}

function parts(sheet: ResetSheetState | null, reset: ResetController, { live, now }: { live: boolean; now?: Date }, first: RefObject<HTMLButtonElement | null>): { title: string; content: ReactNode; footer: ReactNode } {
  if (!sheet) return { title: '', content: null, footer: null };
  if (sheet.kind === 'ask') {
    const { facts, note, off, busy } = sheet;
    return {
      title: 'Reset to template?',
      content: (
        <>
          {note ? <Said note={note} /> : null}
          {facts ? <Facts facts={facts} live={live} now={now} /> : note ? null : <Reading />}
        </>
      ),
      footer: (
        <>
          <Button ref={first} onClick={reset.close} disabled={busy}>
            Cancel
          </Button>
          {!facts && note?.tone === 'bad' ? (
            <Button onClick={() => void reset.retry()}>Try again</Button>
          ) : (
            <Button variant="danger" icon={icon(ArrowPathIcon)} busy={busy} busyLabel="Resetting" disabled={!facts || off || Boolean(facts.editing || facts.blocked)} onClick={() => void reset.reset()}>
              Reset to template
            </Button>
          )}
        </>
      ),
    };
  }
  if (sheet.kind === 'stopped') {
    const { at, busy } = sheet;
    const undoing = at.kind === 'put-back';
    return {
      title: undoing ? 'Put back stopped part way' : 'Reset stopped part way',
      content: (
        <>
          <Said note={{ tone: 'bad', lead: at.error ?? 'Rock stopped answering.', rest: 'Some activities are from the template and some are yours.' }} />
          <p style={PLAIN}>
            Put it back returns your {at.count === null ? 'activities' : activities(at.count)}. Try again finishes {undoing ? 'putting it back' : 'the reset'}.
          </p>
        </>
      ),
      footer: (
        <>
          <Button ref={first} busy={busy} busyLabel={undoing ? 'Putting it back' : 'Resetting'} onClick={() => void reset.tryAgain()}>
            Try again
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void reset.putItBack()}>
            Put it back
          </Button>
        </>
      ),
    };
  }
  if (sheet.kind === 'back') {
    const { preview, note, busy } = sheet;
    return {
      title: 'Put the runsheet back?',
      content: (
        <>
          {note ? <Said note={note} /> : null}
          {preview ? <SinceList preview={preview} /> : note ? null : <Reading />}
          {preview ? <p style={PLAIN}>{putBackLine(preview)}</p> : null}
        </>
      ),
      footer: (
        <>
          <Button ref={first} onClick={reset.close} disabled={busy}>
            Cancel
          </Button>
          {!preview && note ? (
            <Button onClick={() => void reset.retry()}>Try again</Button>
          ) : (
            <Button variant="primary" icon={icon(ArrowUturnLeftIcon)} busy={busy} busyLabel="Putting it back" disabled={!preview} onClick={() => void reset.confirmBack()}>
              Put it back
            </Button>
          )}
        </>
      ),
    };
  }
  return {
    title: 'Not everything is as it was',
    content: (
      <Note tone="warn">
        <b>These activities are not as they were saved:</b>
        <ul aria-label="Not as they were saved" style={WRAP}>
          {sheet.activities.map((name, index) => (
            <li key={index}>{name}</li>
          ))}
        </ul>
      </Note>
    ),
    footer: (
      <Button ref={first} onClick={reset.close}>
        Close
      </Button>
    ),
  };
}
