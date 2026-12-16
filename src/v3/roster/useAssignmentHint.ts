'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ACCEPT_WIDTH, DECLINE_WIDTH, createHintStore, scheduleHint, type HintPlan } from '@/v3/motion';
import { useShell } from '@/v3/shell/ShellContext';
import { uiMotion } from '@/v3/ui/uiMotion';
import { TOUCH_BELOW, type SwipeHost, type SwipeRowHandle } from './swipeHost';

/**
 * The first-use hint for assignments (SPEC 14.8): a tip line above the list and, in expressive
 * motion, the first fully visible eligible row slides to show Accept, returns, shows Decline,
 * returns. Any touch stops it. It cannot run an action: it only moves the row.
 */

/** A row is "fully visible" below the page bar and above the tab bar. */
const BAR_CLEARANCE = 110;
const TAB_CLEARANCE = 60;
/** Beats of the peek (ms): before it starts, held open, between the two sides. */
const PEEK_START_MS = 350;
const PEEK_HOLD_MS = 460;
const PEEK_GAP_MS = 140;
/** Scrolling that brings an eligible row in is acted on once it has settled. */
const SCROLL_SETTLE_MS = 260;

function isTouchLayout(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return window.innerWidth < TOUCH_BELOW || coarse;
}

function fullyVisible(row: SwipeRowHandle): boolean {
  const rect = row.element.getBoundingClientRect();
  return rect.top > BAR_CLEARANCE && rect.bottom < window.innerHeight - TAB_CLEARANCE;
}

export interface AssignmentHint {
  /** The tip line is showing. */
  tip: boolean;
  dismiss(): void;
}

export function useAssignmentHint(
  host: SwipeHost,
  input: {
    hasEligible: boolean;
    overlayOpen: boolean;
    /** Fixtures: show or hide the tip as it stands and never schedule the real hint. */ fixedTip?: boolean;
  },
): AssignmentHint {
  const personId = useShell()?.user.email;
  const store = useMemo(() => createHintStore({ personId }), [personId]);
  const [tip, setTip] = useState(input.fixedTip ?? false);
  const latest = useRef({ host, ...input });
  useEffect(() => {
    latest.current = { host, ...input };
  });
  const stopPeek = useRef<(() => void) | null>(null);

  const peek = useCallback(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let dead = false;
    let row: SwipeRowHandle | null = null;
    let onScroll: (() => void) | null = null;
    const later = (fn: () => void, ms: number) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (!dead) fn();
      }, ms);
      timers.add(timer);
    };
    const stop = () => {
      dead = true;
      timers.forEach(clearTimeout);
      timers.clear();
      if (onScroll) window.removeEventListener('scroll', onScroll);
      document.removeEventListener('pointerdown', stop, true);
      row?.endPeek();
      stopPeek.current = null;
    };
    const go = (target: SwipeRowHandle, to: number, then: () => void, wait: number) => {
      target.peekTo(to, () => later(then, wait));
    };
    const run = (target: SwipeRowHandle) => {
      row = target;
      const home = (next: () => void) => (): void => go(target, 0, next, PEEK_GAP_MS);
      later(
        () =>
          go(
            target,
            ACCEPT_WIDTH,
            home(() => go(target, -DECLINE_WIDTH, home(stop), PEEK_HOLD_MS)),
            PEEK_HOLD_MS,
          ),
        PEEK_START_MS,
      );
    };
    const find = () => latest.current.host.rows().find((candidate) => candidate.canPeek() && !candidate.busy() && fullyVisible(candidate));
    const first = find();
    if (first) run(first);
    else {
      // No eligible row on screen: wait for the first scroll that brings one in.
      let settle: ReturnType<typeof setTimeout> | undefined;
      onScroll = () => {
        clearTimeout(settle);
        settle = setTimeout(() => {
          const found = find();
          if (!found || dead) return;
          window.removeEventListener('scroll', onScroll as () => void);
          onScroll = null;
          run(found);
        }, SCROLL_SETTLE_MS);
        timers.add(settle);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
    }
    document.addEventListener('pointerdown', stop, true);
    stopPeek.current = stop;
  }, []);

  useEffect(() => {
    if (input.fixedTip !== undefined) return;
    const cancel = scheduleHint({
      store,
      getEnvironment: () => ({
        context: 'assignments',
        touchLayout: isTouchLayout(),
        overlayOpen: latest.current.overlayOpen,
        reordering: false,
        serviceRunning: false,
        roleHasGesture: latest.current.hasEligible,
        hasEligibleRow: latest.current.hasEligible,
        mode: uiMotion.mode,
      }),
      show: (plan: HintPlan) => {
        setTip(true);
        if (plan.peek) peek();
      },
    });
    return cancel;
  }, [store, input.hasEligible, input.fixedTip, peek]);

  useEffect(() => () => stopPeek.current?.(), []);

  const dismiss = useCallback(() => {
    stopPeek.current?.();
    setTip(false);
  }, []);

  return { tip, dismiss };
}
