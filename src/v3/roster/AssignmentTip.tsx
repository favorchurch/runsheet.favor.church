'use client';

import { ArrowsRightLeftIcon } from '@heroicons/react/24/outline';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { HINT_TIPS } from '@/v3/motion';
import { uiMotion } from '@/v3/ui/uiMotion';
import { SwipeHostContext, useSwipeHostController, type SwipeHost } from './swipeHost';
import { useAssignmentHint, type AssignmentHint } from './useAssignmentHint';
import type { AssignmentResponses } from './useAssignmentResponses';

/** The tip line above the list: it does not block anything and stays until dismissed or the screen is left. */
export function AssignmentTip({ hint }: { hint: AssignmentHint }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = hint.tip;
  useLayoutEffect(() => {
    if (shown) uiMotion.animate(ref.current, [{ opacity: 0 }, { opacity: 1 }], 'effects');
  }, [shown]);
  if (!shown) return null;
  return (
    <div ref={ref} className="v3-tip" role="note">
      <ArrowsRightLeftIcon aria-hidden="true" className="v3-ic" />
      <span>{HINT_TIPS.assignments}</span>
      <button type="button" className="v3-tip-ok" onClick={hint.dismiss}>
        Got it
      </button>
    </div>
  );
}

export interface AssignmentSwiping {
  host: SwipeHost;
  hint: AssignmentHint;
}

/** Wraps the screen's rows: each reads the host from here. */
export function SwipeScope({ host, children }: { host: SwipeHost; children: ReactNode }) {
  return <SwipeHostContext.Provider value={host}>{children}</SwipeHostContext.Provider>;
}

/**
 * Swiping for a screen of assignment rows: the host that keeps one row open and shares the
 * hold gate, and the first-use hint. `hasEligible` is whether any row on screen can be swiped.
 */
export function useAssignmentSwiping(
  responses: AssignmentResponses,
  input: {
    hasEligible: boolean;
    overlayOpen: boolean;
    poses?: Readonly<Record<number, number>>;
    fixedTip?: boolean;
  },
): AssignmentSwiping {
  const host = useSwipeHostController(responses.gate, input.poses);
  const hint = useAssignmentHint(host, input);
  return { host, hint };
}
