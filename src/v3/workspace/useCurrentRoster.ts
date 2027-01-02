'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AUTH_REQUIRED_ERROR } from '@/lib/signedOut';
import { isRosterOld, rosterReadAt } from '@/lib/v3/plan/rosterAge';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { loadActions } from '@/v3/recovery/loadActions';
import { formatConfirmed } from '@/v3/offline/time';
import { OVERLAY_OPEN_EVENT } from '@/v3/ui/overlayHistory';
import { subscribeAddress } from './compareReturn';
import { planLoadState } from './heading';
import { wasLoadedAhead } from './loadedAhead';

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
}

interface LessAccess {
  refused: Refusal | null;
  /** This person may still see the runsheet, but not edit it any more. */
  lostEdit: boolean;
}

/**
 * What an answer took away, by the plan it was about. The browser can open the same plan again (Back, Forward, a card)
 * when the person left before the new page came, and it must not show what was taken away, not even at first. A plan
 * the server sends later is another object, so it starts with nothing here.
 */
const lessAccess = new WeakMap<ServicePlan, LessAccess>();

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
 * One loaded ahead asked the server nothing when it was opened, so it is read once more however new its names are:
 * the person may have lost the right to it since. With names under 30 seconds old that is silent, and only a
 * refusal or a changed edit right does anything.
 * Decided at opening and once for each plan, so a runsheet left open, or a slow answer, reads nothing again.
 * `readPageAgain` is called when the answer says this person may not see the runsheet any more, or may now edit it
 * or no longer: only a new read of the page brings everything right. It is not waited for: `refused` says at once that
 * nothing of the runsheet may be shown, and someone who lost only the edit right has no edit controls and no preacher
 * notes. The new page's names are at most 30 seconds old, so it reads nothing again.
 * That stays with the plan: opened again, it is so from the first render, and the page itself is read again at once,
 * so access that came back shows.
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
  // Only the plan it opened with: one that came later was read from the server just then.
  const [openedAhead] = useState(() => (wasLoadedAhead(loaded.channelId) ? loaded : null));
  const check = old !== null || openedAhead === loaded;
  const [answer, setAnswer] = useState<Answer | null>(null);

  const readPage = useRef(readPageAgain);
  readPage.current = readPageAgain;

  useEffect(() => {
    if (!check || held) return;
    let live = true;
    let stop: (() => void) | undefined;
    const done = (names: Names | null) => {
      if (live) setAnswer({ to: loaded, names });
    };
    const askForPage = () => {
      if (!live) return;
      readPage.current();
      // Until the page brings another plan.
      stop = afterHistoryStep(() => readPage.current());
    };
    const leave = () => {
      live = false;
      stop?.();
    };
    if (lessAccess.has(loaded)) {
      askForPage();
      return leave;
    }
    void loadActions(() => import('@/server-actions/v3/plan/getServicePlan'))
      .then(({ getServicePlan }) => getServicePlan(loaded.channelId))
      .then(
        (result) => {
          // What is taken away is kept also when the person has left meanwhile.
          if (result.success) {
            const { keyRoles, rosterUrl, canEdit } = result.plan;
            if (loaded.canEdit && !canEdit) lessAccess.set(loaded, { refused: null, lostEdit: true });
            done({ keyRoles, rosterUrl });
            if (canEdit === loaded.canEdit) return;
          } else {
            const refused = planLoadState(result) === 'no-access';
            if (refused) lessAccess.set(loaded, { refused: result.error === AUTH_REQUIRED_ERROR ? 'signed-out' : 'no-access', lostEdit: false });
            done(null);
            if (!refused) return;
          }
          askForPage();
        },
        () => done(null),
      );
    return leave;
  }, [check, held, loaded]);

  // Names under 30 seconds old stay: the answer was then only about access.
  const answered = old && answer?.to === loaded ? answer : null;
  const names = answered?.names;
  const { refused = null, lostEdit = false } = lessAccess.get(loaded) ?? {};
  const failed = answered !== null && !names && !refused;
  const plan = useMemo(() => {
    const named = names ? { ...loaded, ...names } : loaded;
    return lostEdit ? viewOnly(named) : named;
  }, [loaded, names, lostEdit]);
  const mark = useMemo(() => (old && !names ? { from: old.from, failed } : null), [old, names, failed]);
  return { plan, mark, refused };
}
