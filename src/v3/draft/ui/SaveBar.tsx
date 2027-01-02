'use client';

import { CheckIcon, ExclamationTriangleIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { useKeyboardOpen, useTouchKeyboard } from '@/v3/cell-bar/useTouchKeyboard';
import { Button, Dot, Spinner } from '@/v3/ui';
import { barText, type DraftBarState } from './words';

/** How long "Saved" stays before the bar leaves. */
export const SAVED_BAR_MS = 2000;

function BarIcon({ kind }: { kind: DraftBarState['kind'] }) {
  if (kind === 'changed') return <Dot />;
  if (kind === 'saving') return <Spinner />;
  const Icon = kind === 'saved' ? CheckIcon : kind === 'offline' ? SignalSlashIcon : ExclamationTriangleIcon;
  return <Icon aria-hidden="true" className="v3-ic" />;
}

export interface SaveBarProps {
  /** Null while there is nothing to save. Keep the bar mounted: its live region announces what comes next. */
  state: DraftBarState | null;
  onCancel: () => void;
  /** Save, and Try again after a failure. */
  onSave: () => void;
  onReview: () => void;
  savedMs?: number;
  /** "Saved" has had its time. Drop `saved` from the state here, or a bar mounted again shows it again. */
  onLeft?: () => void;
}

/**
 * The Table's one bar (issue 542, D3 and D4): the count, Cancel and Save. It is a plain flex child that the
 * host places at the end of the table, so no row can hide under it. The message is the live region, and it
 * changes only when the state or a count does, so typing in a changed cell says nothing.
 *
 * While the on-screen keyboard is open (issue 757) the bar has no buttons and takes no room: only its live region
 * stays. On a touch keyboard device a press takes no focus from a field, which would move the bar from under the
 * finger: the focus moves to the button at the click.
 */
export function SaveBar({ state, onCancel, onSave, onReview, savedMs = SAVED_BAR_MS, onLeft }: SaveBarProps) {
  const saved = state?.kind === 'saved';
  const [left, setLeft] = useState(false);
  const leftRef = useRef(onLeft);
  leftRef.current = onLeft;
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => {
      setLeft(true);
      leftRef.current?.();
    }, savedMs);
    return () => {
      clearTimeout(timer);
      setLeft(false);
    };
  }, [saved, savedMs]);

  const away = useKeyboardOpen();
  const touch = useTouchKeyboard();
  const actions = useRef({ onCancel, onSave, onReview });
  actions.current = { onCancel, onSave, onReview };
  /** The field's blur runs first, with what it was still composing, and the action reads the page after it. */
  const press = (action: keyof typeof actions.current) => (event: ReactMouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    if (touch) flushSync(() => button.focus({ preventScroll: true }));
    actions.current[action]();
  };
  const holdFocus = touch ? (event: ReactMouseEvent) => event.preventDefault() : undefined;

  const shown = saved && left ? null : state;
  const kind = shown?.kind;
  const text = shown ? barText(shown) : null;
  return (
    <div
      className="v3-dbar"
      data-tone={kind ?? 'none'}
      data-keyboard={away || undefined}
      role={shown && !away ? 'region' : undefined}
      aria-label={shown && !away ? 'Unsaved changes' : undefined}
    >
      <p className="v3-dbar-msg" role="status">
        {kind ? <BarIcon kind={kind} /> : null}
        {text ? (
          <span className="v3-dbar-text">
            <b>{text.lead}</b>
            {text.rest ? <span className={text.stays ? 'v3-dbar-rest v3-dbar-stays' : 'v3-dbar-rest'}>{text.rest}</span> : null}
          </span>
        ) : null}
      </p>
      {kind && kind !== 'saved' && !away ? (
        <>
          <Button disabled={kind === 'saving'} onMouseDown={holdFocus} onClick={press('onCancel')}>
            Cancel
          </Button>
          {kind === 'review' ? (
            <Button variant="primary" onMouseDown={holdFocus} onClick={press('onReview')}>
              Review
            </Button>
          ) : (
            <Button variant="primary" busy={kind === 'saving'} busyLabel="Saving" disabled={kind === 'offline'} onMouseDown={holdFocus} onClick={press('onSave')}>
              {(shown?.kind === 'failed' && !shown.outdated) || kind === 'partly' ? 'Try again' : 'Save'}
            </Button>
          )}
        </>
      ) : null}
    </div>
  );
}
