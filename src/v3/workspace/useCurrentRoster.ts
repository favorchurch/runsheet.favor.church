'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isRosterOld, rosterReadAt } from '@/lib/v3/plan/rosterAge';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { formatConfirmed } from '@/v3/offline/time';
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

interface Answer {
  to: ServicePlan;
  /** Null when no names came: the read failed, or this person was refused. */
  names: Names | null;
  /** This person may not edit, or not even see, the runsheet any more. */
  withdrawn: boolean;
  failed: boolean;
}

/** The plan as someone who may only view gets it: no edit controls and no preacher notes. */
function viewOnly(plan: ServicePlan): ServicePlan {
  const { preacherNotes: _notes, ...rest } = plan;
  return { ...rest, canEdit: false };
}

/**
 * Issue 644: a runsheet the browser held (loaded ahead, or opened before) can have names over 30 seconds old when
 * it opens. They are then read once more, through the same read as the page's, while the rest shows at once.
 * Decided at opening and once for each plan, so a runsheet left open, or a slow answer, reads nothing again.
 * `onAccessChanged` is called when the answer says this person may not see the runsheet any more, or may now edit it
 * or no longer: only a new read of the page shows the right screen. Until that is in, someone who lost access has
 * no edit controls and no preacher notes. The new page's names are at most 30 seconds old, so it reads nothing again.
 */
export function useCurrentRoster(loaded: ServicePlan, held: boolean, onAccessChanged: () => void): { plan: ServicePlan; mark: RosterMark | null } {
  const old = useMemo(() => {
    const readAt = rosterReadAt(loaded);
    return readAt !== null && isRosterOld(readAt) ? { from: formatConfirmed(new Date(readAt).toISOString()) } : null;
  }, [loaded]);
  const [answer, setAnswer] = useState<Answer | null>(null);

  const accessChanged = useRef(onAccessChanged);
  accessChanged.current = onAccessChanged;
  useEffect(() => {
    if (!old || held) return;
    let live = true;
    const done = (names: Names | null, withdrawn = false) => {
      if (live) setAnswer({ to: loaded, names, withdrawn, failed: !names && !withdrawn });
    };
    void import('@/server-actions/v3/plan/getServicePlan')
      .then(({ getServicePlan }) => getServicePlan(loaded.channelId))
      .then(
        (result) => {
          const refused = !result.success && planLoadState(result) === 'no-access';
          const canEdit = result.success ? result.plan.canEdit : loaded.canEdit && !refused;
          done(result.success ? { keyRoles: result.plan.keyRoles, rosterUrl: result.plan.rosterUrl } : null, refused || (loaded.canEdit && !canEdit));
          if (live && (refused || canEdit !== loaded.canEdit)) accessChanged.current();
        },
        () => done(null),
      );
    return () => {
      live = false;
    };
  }, [old, held, loaded]);

  const answered = old && answer?.to === loaded ? answer : null;
  const names = answered?.names;
  const withdrawn = answered?.withdrawn ?? false;
  const failed = answered?.failed ?? false;
  const plan = useMemo(() => {
    const named = names ? { ...loaded, ...names } : loaded;
    return withdrawn ? viewOnly(named) : named;
  }, [loaded, names, withdrawn]);
  const mark = useMemo(() => (old && !names ? { from: old.from, failed } : null), [old, names, failed]);
  return { plan, mark };
}
