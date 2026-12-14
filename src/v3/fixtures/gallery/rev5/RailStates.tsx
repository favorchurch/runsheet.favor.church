'use client';

import { useEffect, useRef, type ReactNode } from 'react';

type Step = 'collapse' | 'collapse-midway' | 'focus-toggle' | 'open-account';

const TOGGLE = '.v3-rail-tog';
const ACCOUNT_AVATAR = '.v3-top-av';
const POLL_LIMIT = 100;

/** Runs the steps once the wrapped (lazily loaded) fixture has mounted its shell. */
function runSteps(root: HTMLElement, steps: readonly Step[]): boolean {
  const toggle = root.querySelector<HTMLButtonElement>(TOGGLE);
  if (!toggle) return false;
  for (const step of steps) {
    if (step === 'collapse' || step === 'collapse-midway') {
      if (toggle.getAttribute('aria-expanded') === 'true') toggle.click();
    }
    if (step === 'focus-toggle') toggle.focus();
    if (step === 'open-account') root.querySelector<HTMLButtonElement>(ACCOUNT_AVATAR)?.click();
  }
  return true;
}

/** Freezes the rail width and label transitions halfway so the render is a stable mid-collapse frame. */
function freezeMidway(root: HTMLElement) {
  requestAnimationFrame(() => {
    for (const animation of root.getAnimations({ subtree: true })) {
      const timing = animation.effect?.getComputedTiming();
      const total = Number(timing?.endTime ?? 0);
      if (total > 0) {
        animation.pause();
        animation.currentTime = total / 2;
      }
    }
  });
}

/**
 * Drives the shell of the wrapped fixture into a rail state the registered fixtures only show at
 * rest: collapsed, collapsing mid-animation, or the expand button focused. The shell owns its own
 * state, so this clicks its real controls instead of forking it. Fixture data only.
 */
export function RailState({ steps, children }: { steps: readonly Step[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let tries = 0;
    let frame = 0;
    const attempt = () => {
      if (runSteps(root, steps)) {
        if (steps.includes('collapse-midway')) freezeMidway(root);
        return;
      }
      if (++tries < POLL_LIMIT) frame = requestAnimationFrame(attempt);
    };
    attempt();
    return () => cancelAnimationFrame(frame);
  }, [steps]);
  return (
    <div ref={ref} style={{ display: 'contents' }}>
      {children}
    </div>
  );
}
