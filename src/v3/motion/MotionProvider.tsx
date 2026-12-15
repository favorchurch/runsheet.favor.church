'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import {
  animate as animateToken,
  fade as fadeElement,
  springTo as springToPosition,
  type Animatable,
  type MotionHandle,
  type MotionKeyframe,
  type SpringToOptions,
} from './animate';
import { resolveMotionMode, type MotionMode, type MotionPreference } from './mode';
import { resolveToken, type ResolvedToken, type TokenName } from './tokens';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

const canMatchMedia = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function';

function subscribeReduced(onChange: () => void) {
  if (!canMatchMedia()) return () => undefined;
  const query = window.matchMedia(REDUCED_QUERY);
  // Safari 13 and earlier only have the deprecated addListener.
  if (query.addEventListener) {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}
const reducedSnapshot = () => canMatchMedia() && window.matchMedia(REDUCED_QUERY).matches;
const reducedServerSnapshot = () => false;

export interface MotionApi {
  mode: MotionMode;
  token(name: TokenName): ResolvedToken | null;
  animate(el: Animatable | null | undefined, keyframes: MotionKeyframe[], name: TokenName, options?: { delayMs?: number; fill?: FillMode }): MotionHandle;
  fade(el: Animatable | null | undefined, from: number, to: number, ms: number, options?: { delayMs?: number; fill?: FillMode }): MotionHandle;
  springTo(options: Omit<SpringToOptions, 'mode'>): { stop(): void };
}

const MotionContext = createContext<MotionApi | null>(null);

/**
 * Resolves the mode (system reduce-motion, the account preference, a running service) and marks
 * the subtree with data-motion so tokens.css switches the --m-* variables with it. The wrapper
 * is display: contents and adds no box. The same attribute is set on the document element once
 * mounted, so menus and dialogs portaled outside the wrapper follow the mode too.
 */
export function MotionProvider({
  preference = 'system',
  serviceRunning = false,
  children,
}: {
  preference?: MotionPreference;
  serviceRunning?: boolean;
  children: ReactNode;
}) {
  const systemReduced = useSyncExternalStore(subscribeReduced, reducedSnapshot, reducedServerSnapshot);
  const mode = resolveMotionMode({ preference, systemReduced, serviceRunning });
  useEffect(() => {
    const root = document.documentElement;
    const before = root.dataset.motion;
    root.dataset.motion = mode;
    return () => {
      if (before === undefined) delete root.dataset.motion;
      else root.dataset.motion = before;
    };
  }, [mode]);
  const token = useCallback((name: TokenName) => resolveToken(name, mode), [mode]);
  const api = useMemo<MotionApi>(
    () => ({
      mode,
      token,
      animate: (el, keyframes, name, options) => animateToken(el, keyframes, name, { mode, ...options }),
      fade: (el, from, to, ms, options) => fadeElement(el, from, to, ms, { mode, ...options }),
      springTo: (options) => springToPosition({ ...options, mode }),
    }),
    [mode, token],
  );
  return (
    <MotionContext.Provider value={api}>
      <div data-motion={mode} className="contents">
        {children}
      </div>
    </MotionContext.Provider>
  );
}

export function useMotion(): MotionApi {
  const api = useContext(MotionContext);
  if (!api) throw new Error('useMotion must be used inside a MotionProvider');
  return api;
}
