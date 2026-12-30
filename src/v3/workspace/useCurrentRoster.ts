'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AUTH_REQUIRED_ERROR } from '@/lib/signedOut';
import { isRosterOld, rosterReadAt } from '@/lib/v3/plan/rosterAge';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { formatConfirmed } from '@/v3/offline/time';
import { OVERLAY_OPEN_EVENT } from '@/v3/ui/overlayHistory';
import { subscribeAddress } from './compareReturn';
import { planLoadState } from './heading';

/** Said beside names that are over 30 seconds old at opening: when they are from, and whether newer ones are coming. */
export interface RosterMark {
  from: string;
  /** The names could not be read again. */
  failed: boolean;
}

/** Above the offline workspace, which does not pass it along. Null while the names are current. */
export const RosterMarkContext = createContext<RosterMark | null>(null);
export const useRosterMark = () => useContext(RosterMarkContext);

export const rosterMarkText = ({ from, failed }: RosterMark) => `From ${from}. ${failed ? 'Could not get the latest.' : 'Getting the latest.'}`;

type Names = Pick<ServicePlan, 'keyRoles' | 'rosterUrl'>;

/** Why nothing of the runsheet may be shown any more: it is not this person's to see, or their sign-in ended. */
export type Refusal = 'no-access' | 'signed-out';

interface Answer {
  to: ServicePlan;
  /** Null when no names came: the read failed, or this person was refused. */
  names: Names | null;
  refused: Refusal | null;
  /** This person may still see the runsheet, but not edit it any more. */
  lostEdit: boolean;
}

/** The plan as someone who may only view gets it: no edit controls and no preacher notes. */
function viewOnly(plan: ServicePlan): ServicePlan {
  const { preacherNotes: _notes, ...rest } = plan;
  return { ...rest, canEdit: false };
}

/**
 * Calls `again` once, after the next history step that stays on this page. Next drops a refresh when such a step comes
 * before its answer, and does not repeat it. An overlay takes one when it opens and when it closes, as the editor does
 * when the edit right goes. Returns the way to stop waiting.
 */
function afterHistoryStep(again: () => void): () => void {
  const page = window.location.pathname;
  let timer: number | undefined;
  const step = () => {
    window.clearTimeout(timer);
    // After every other listener, the router's too: what is asked for before it has seen the step is dropped as well.
    timer = window.setTimeout(() => {
      stop();
      if (window.location.pathname === page) again();
    }, 0);
  };
  const unsubscribe = subscribeAddress(step);
  window.addEventListener(OVERLAY_OPEN_EVENT, step);
  const stop = () => {
    window.clearTimeout(timer);
    unsubscribe();
    window.removeEventListener(OVERLAY_OPEN_EVENT, step);
  };
  return stop;
}

/**
 * Issue 644: a runsheet the browser held (loaded ahead, or opened before) can have names over 30 seconds old when
 * it opens. They are then read once more, through the same read as the page's, while the rest shows at once.
 * Decided at opening and once for each plan, so a runsheet left open, or a slow answer, reads nothing again.
 * `readPageAgain` is called when the answer says this person may not see the runsheet any more, or may now edit it
 * or no longer: only a new read of the page brings everything right. It is not waited for: `refused` says at once that
 * nothing of the runsheet may be shown, and someone who lost only the edit right has no edit controls and no preacher
 * notes. The new page's names are at most 30 seconds old, so it reads nothing again.
 *
 */
export function useCurrentRoster(
  loaded: ServicePlan,
  held: boolean,
  readPageAgain: () => void,
): { plan: ServicePlan; mark: RosterMark | null; refused: Refusal | null } {
  const old = useMemo(() => {
    const readAt = rosterReadAt(loaded);
    return readAt !== null && isRosterOld(readAt) ? { from: formatConfirmed(new Date(readAt).toISOString()) } : null;
  }, [loaded]);
  const [answer, setAnswer] = useState<Answer | null>(null);

  const readPage = useRef(readPageAgain);
  readPage.current = readPageAgain;

  useEffect(() => {
    if (!old || held) return;
    let live = true;
    let stop: (() => void) | undefined;
    const done = (names: Names | null, refused: Refusal | null = null, lostEdit = false) => {
      if (live) setAnswer({ to: loaded, names, refused, lostEdit });
    };
    void import('@/server-actions/v3/plan/getServicePlan')
      .then(({ getServicePlan }) => getServicePlan(loaded.channelId))
      .then(
        (result) => {
          if (!live) return;
          if (result.success) {
            const { keyRoles, rosterUrl, canEdit } = result.plan;
            done({ keyRoles, rosterUrl }, null, loaded.canEdit && !canEdit);
            if (canEdit === loaded.canEdit) return;
          } else {
            const refused = planLoadState(result) === 'no-access';
            done(null, !refused ? null : result.error === AUTH_REQUIRED_ERROR ? 'signed-out' : 'no-access');
            if (!refused) return;
          }
          readPage.current();
          // Until the page brings another plan.
          stop = afterHistoryStep(() => readPage.current());
        },
        () => done(null),
      );
    return () => {
      live = false;
      stop?.();
    };
  }, [old, held, loaded]);

  const answered = old && answer?.to === loaded ? answer : null;
  const names = answered?.names;
  const refused = answered?.refused ?? null;
  const lostEdit = answered?.lostEdit ?? false;
  const failed = answered !== null && !names && !refused;
  const plan = useMemo(() => {
    const named = names ? { ...loaded, ...names } : loaded;
    return lostEdit ? viewOnly(named) : named;
  }, [loaded, names, lostEdit]);
  const mark = useMemo(() => (old && !names ? { from: old.from, failed } : null), [old, names, failed]);
  return { plan, mark, refused };
}
