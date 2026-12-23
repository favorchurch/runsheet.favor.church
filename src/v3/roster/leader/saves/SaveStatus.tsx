'use client';

import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useEffect, useSyncExternalStore } from 'react';
import toast from 'react-hot-toast';
import { Button, VisuallyHidden } from '@/v3/ui';
import { awayToastId } from './appSaves';
import type { SaveFailure, SaveQueue } from './saveQueue';

export const useSaves = (saves: SaveQueue) => useSyncExternalStore(saves.subscribe, saves.getSnapshot, saves.getSnapshot);

const ANSWER: Record<NonNullable<SaveFailure['action']>, (failure: SaveFailure) => string> = {
  retry: () => 'Try again',
  anyway: (f) => `${f.change.action === 'move' ? 'Move' : f.change.action === 'assign' ? 'Assign' : 'Send'} anyway`,
  resend: () => 'Resend confirmation',
};

/**
 * What the roster says about saves, on every view: a polite announcement of what started saving, and
 * one entry for each change that did not land, kept until the leader answers it. None is only a toast.
 */
export function SaveStatus({ saves, gridShown, online }: { saves: SaveQueue; gridShown: boolean; online: boolean }) {
  const { announcement, failures } = useSaves(saves);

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
          <ul>
            {failures.map((failure) => (
              <li key={failure.key} role="alert">
                <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
                <div>
                  <p>
                    <strong>{failure.title}</strong>
                  </p>
                  <p>{failure.who}</p>
                  <p>{failure.reason}</p>
                  <div className="v3-lr-fail-actions">
                    {failure.action ? (
                      <Button disabled={!online} onClick={() => saves.answerFailure(failure.key)}>
                        {ANSWER[failure.action](failure)}
                      </Button>
                    ) : null}
                    <Button variant="quiet" onClick={() => saves.dismiss(failure.key)}>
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
