'use client';

import toast from 'react-hot-toast';
import { createSaveQueue } from './saveQueue';

export const awayToastId = (key: number) => `v3-roster-save-${key}`;

/**
 * The app's one queue of roster changes. A failure that lands after the leader has left Roster is told
 * by a toast that stays until it is dismissed, and stays listed for when they come back.
 */
export const appSaves = createSaveQueue({
  tellAway: (failure) => {
    const id = awayToastId(failure.key);
    toast.error(
      <span>
        {failure.title}: {failure.who}. {failure.reason}{' '}
        <button type="button" onClick={() => toast.dismiss(id)}>
          Dismiss
        </button>
      </span>,
      { id, duration: Infinity },
    );
  },
});
