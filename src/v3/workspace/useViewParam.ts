'use client';

import { useCallback, useEffect, useRef } from 'react';
import { askToLeave, getPending, hasUnsaved } from '@/v3/draft/leave/guard';
import { withoutOverlay } from '@/v3/ui/overlayHistory';
import { parseView, sameView, TIMELINE, withView, type ViewState } from './viewParam';

export interface UseViewParamResult {
  /**
   * Drops a view the address named that is still waiting to be put in place (Compare waiting for its service
   * list). Call it when the person chooses a view: that choice is a step of its own, so the address must not
   * settle over it by replacing the entry.
   */
  cancelRestore: () => void;
  /**
   * The next change of view is the draft's own, to where its changes are (runsheet 542): nothing is left
   * behind, so it is not asked about. Call it only when the view is about to change.
   */
  keepDraft: () => void;
}

export interface UseViewParamOptions {
  /** The view on screen now. */
  current: ViewState;
  /** Bulk edit can be shown (the person may edit or read the table, and not a reading-first service). */
  bulkAvailable: boolean;
  /** Compare can be shown. */
  compareAvailable: boolean;
  /** Puts the workspace in this view. Compare reads the services in `with` before it shows. */
  apply: (state: ViewState) => void;
  /** Compare is still reading the services an address named. */
  settling: boolean;
  /**
   * Runs first on Back and Forward, while the screen still shows the view the step was taken from. True
   * when it puts compare back itself: compare is then shown even without a service list to offer it.
   */
  onStep: () => boolean;
  /** Leaves the address alone: a saved copy offers no views, and must not rewrite the one asked for. */
  frozen?: boolean;
  /** False while the address is another service's: Back is leaving, and this screen does not follow it. */
  owns?: () => boolean;
}

function here(): ViewState {
  return parseView(window.location.search);
}

function rewrite(method: 'pushState' | 'replaceState', state: ViewState) {
  // A new step is a view change, not the open editor's entry (its close must not step back over it).
  const entry = method === 'pushState' ? withoutOverlay(window.history.state) : window.history.state;
  window.history[method](entry, '', window.location.pathname + withView(window.location.search, state) + window.location.hash);
}

/**
 * Keeps the address in step with the view (issue 336). The address is the truth: when the view on
 * screen differs from the one it names, one history entry is pushed with `?view=`. So a switch makes
 * one entry, a step another feature already made (Back to compare, issue 330) makes none, and Back and
 * Forward, which move the address first, put the view back without adding any. An address that names a
 * view opens it. Nothing navigates: the page, its scroll position and unsaved edits stay as they are.
 * With unsaved changes a change of view asks first (issue 542): the view is put back until it is answered.
 */
export function useViewParam({ current, bulkAvailable, compareAvailable, apply, settling, onStep, frozen = false, owns }: UseViewParamOptions): UseViewParamResult {
  /** A view the address named is being put in place: where it ends up replaces the address rather than adding to it. */
  const restoring = useRef<ViewState | null>(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  const ownsRef = useRef(owns);
  ownsRef.current = owns;
  const latest = useRef({ bulkAvailable, compareAvailable, current });
  latest.current = { bulkAvailable, compareAvailable, current };
  const cancelRestore = useCallback(() => {
    restoring.current = null;
  }, []);
  const keeping = useRef(false);
  const keepDraft = useCallback(() => {
    keeping.current = true;
  }, []);

  const open = useCallback((restored = false) => {
    const wanted = here();
    const can = latest.current;
    const target = (wanted.view === 'bulk' && !can.bulkAvailable) || (wanted.view === 'compare' && !can.compareAvailable && !restored) ? TIMELINE : wanted;
    // The address names a view this person cannot have: it says Timeline instead, without a new entry.
    if (target !== wanted) rewrite('replaceState', target);
    if (sameView(target, can.current)) {
      // Already on screen. A compare still waiting for the service list is no longer wanted (Back to a view while it loaded).
      restoring.current = null;
      if (target.view !== 'compare') applyRef.current(target);
      return;
    }
    restoring.current = target;
    applyRef.current(target);
  }, []);

  // The address a page opens with, and Back and Forward.
  useEffect(() => {
    if (frozen) return;
    if (here().view !== 'timeline') open();
    // A page that opens in a view of its own (its layout was set before the address was read) names it.
    else if (latest.current.current.view !== 'timeline') rewrite('replaceState', latest.current.current);
    // One listener for both: a browser applies one listener's update before it runs the next.
    const onPop = () => {
      if (ownsRef.current?.() !== false) open(onStepRef.current());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [open, frozen]);

  const { view } = current;
  const withKey = current.with.join(',');
  const first = useRef(true);
  // Development StrictMode runs each effect's setup twice. This cleanup re-arms the arrival check, so the second run is still the arrival.
  useEffect(() => () => { first.current = true; }, []);
  useEffect(() => {
    // On arrival the address and the screen are one thing; `open` above brings the screen to it.
    if (first.current) {
      first.current = false;
      return;
    }
    if (settling || frozen) return;
    const named = here();
    const target = restoring.current;
    restoring.current = null;
    const kept = keeping.current;
    keeping.current = false;
    if (sameView(named, current)) return;
    if (!target && !kept && hasUnsaved()) {
      // With the question already open, putting the view back is still settling: the first destination stands.
      if (getPending()) return;
      applyRef.current(named);
      askToLeave(() => applyRef.current(current));
      return;
    }
    // What the address named could not be shown in full (a service that cannot be read): it says what is on screen.
    rewrite(target ? 'replaceState' : 'pushState', current);
    // `current` is read through its two parts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, withKey, settling]);

  return { cancelRestore, keepDraft };
}
