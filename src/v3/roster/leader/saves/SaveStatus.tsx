'use client';

import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import toast from 'react-hot-toast';
import { Button, VisuallyHidden } from '@/v3/ui';
import { awayToastId } from './appSaves';
import { cellId } from './gridOps';
import { placeOfChange, type SaveFailure, type SaveQueue } from './saveQueue';

export const useSaves = (saves: SaveQueue) => useSyncExternalStore(saves.subscribe, saves.getSnapshot, saves.getSnapshot);

const ANSWER: Record<NonNullable<SaveFailure['action']>, (failure: SaveFailure) => string> = {
  retry: () => 'Try again',
  anyway: (f) => `${f.change.action === 'move' ? 'Move' : f.change.action === 'assign' ? 'Assign' : 'Send'} anyway`,
  resend: () => 'Resend confirmation',
};

/**
 * Where focus goes when no failure is left to hold it: the changed cell, or the Team grid without it.
 * Away from the grid, a control of the view shown; the page itself when the view has none yet.
 */
function focusView({ team, change }: SaveFailure) {
  const targets = [
    `[data-cell="${cellId(team.groupId, placeOfChange(change))}"] > .v3-lr-cell`,
    '.v3-lr-table',
    '.v3-lr-who',
    '.v3-lr-tabs [aria-pressed="true"]',
    'main',
  ];
  for (const selector of targets) {
    const target = document.querySelector<HTMLElement>(selector);
    if (target) return target.focus();
  }
}

/**
 * What the roster says about saves, on every view: a polite announcement of what started saving, and
 * one entry for each change that did not land, kept until the leader answers it. None is only a toast.
 */
export function SaveStatus({ saves, gridShown, online }: { saves: SaveQueue; gridShown: boolean; online: boolean }) {
  const { announcement, failures } = useSaves(saves);
  const list = useRef<HTMLUListElement>(null);

  /** Dismisses or answers one. Focus that was in the list moves on with it, never to the page body. */
  const settle = (failure: SaveFailure, how: 'dismiss' | 'answerFailure') => {
    const held = list.current?.contains(document.activeElement);
    flushSync(() => saves[how](failure.key));
    if (!held) return;
    // Listed in the order they happened, so the next one is the first with a later key.
    const left = saves.getSnapshot().failures;
    const next = left.find((f) => f.key > failure.key) ?? left.at(-1);
    if (next) list.current?.querySelector<HTMLElement>(`[data-failure="${next.key}"]`)?.focus();
    else focusView(failure);
  };

  useEffect(() => saves.attachScreen(), [saves]);
  useEffect(() => saves.setGridShown(gridShown), [saves, gridShown]);
  useEffect(() => {
    // Listed here now, so the toast that told it away from Roster goes.
    for (const failure of saves.getSnapshot().failures) toast.dismiss(awayToastId(failure.key));
  }, [saves]);

  return (
    <>
      <VisuallyHidden>
        <span role="status" aria-live="polite">
          {announcement ? <span key={announcement.n}>{announcement.text}</span> : null}
        </span>
      </VisuallyHidden>
      {failures.length ? (
        <section className="v3-lr-fails" aria-label="Changes that need you">
          {/* Stays over the scrolling list, so what is below the fold is not missed. Not a live region. */}
          {failures.length > 1 ? <h2>{failures.length} changes need you</h2> : null}
          <ul ref={list}>
            {failures.map((failure) => (
              <li key={failure.key} data-failure={failure.key} tabIndex={-1}>
                <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
                <div role="alert">
                  <p>
                    <strong>{failure.title}</strong>
                  </p>
                  <p>{failure.who}</p>
                  <p>{failure.reason}</p>
                  <div className="v3-lr-fail-actions">
                    {failure.action ? (
                      <Button disabled={!online} onClick={() => settle(failure, 'answerFailure')}>
                        {ANSWER[failure.action](failure)}
                      </Button>
                    ) : null}
                    <Button variant="quiet" onClick={() => settle(failure, 'dismiss')}>
                      Dismiss
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
