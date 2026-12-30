'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isRosterOld, rosterReadAt } from '@/lib/v3/plan/rosterAge';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { formatConfirmed } from '@/v3/offline/time';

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

/**
 * Issue 644: a runsheet the browser held (loaded ahead, or opened before) can have names over 30 seconds old when
 * it opens. They are then read once more, through the same read as the page's, while the rest shows at once.
 * Decided at opening and once for each plan, so a runsheet left open, or a slow answer, reads nothing again.
 * `onRefused` is called when this person may not see the runsheet any more.
 */
export function useCurrentRoster(loaded: ServicePlan, held: boolean, onRefused: () => void): { plan: ServicePlan; mark: RosterMark | null } {
  const old = useMemo(() => {
    const readAt = rosterReadAt(loaded);
    return readAt !== null && isRosterOld(readAt) ? { from: formatConfirmed(new Date(readAt).toISOString()) } : null;
  }, [loaded]);
  const [answer, setAnswer] = useState<{ to: ServicePlan; names: Names | null } | null>(null);

  const refused = useRef(onRefused);
  refused.current = onRefused;
  useEffect(() => {
    if (!old || held) return;
    let live = true;
    const done = (names: Names | null) => {
      if (live) setAnswer({ to: loaded, names });
    };
    void import('@/server-actions/v3/plan/getServicePlan')
      .then(({ getServicePlan }) => getServicePlan(loaded.channelId))
      .then(
        (result) => {
          if (result.success) return done({ keyRoles: result.plan.keyRoles, rosterUrl: result.plan.rosterUrl });
          done(null);
          if (live && result.notFound) refused.current();
        },
        () => done(null),
      );
    return () => {
      live = false;
    };
  }, [old, held, loaded]);

  const answered = old && answer?.to === loaded ? answer : null;
  const names = answered?.names;
  const plan = useMemo(() => (names ? { ...loaded, ...names } : loaded), [loaded, names]);
  const mark = useMemo(() => (old && !names ? { from: old.from, failed: answered !== null } : null), [old, names, answered]);
  return { plan, mark };
}
