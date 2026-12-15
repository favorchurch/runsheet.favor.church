'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { M38Share } from '@/v3/actions/fixtures/screens';
import { MotionProvider } from '@/v3/motion';
import { M16ViewPopover } from '@/v3/workspace/fixtures/screens';
import { holdAnimationsAt } from './hold';
import { POPOVER_OPENING_MS, SHEET_RISING_MS } from './holdTimes';

/** How long a fixture waits for its overlay to appear before it stops looking. */
const GIVE_UP_MS = 4000;

function AfterMount({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  // While hydrating, the provider still reads the server's answer for the system reduce-motion
  // setting, so an overlay that opens on mount would play in the wrong mode. One frame later the
  // setting is read and the provider has marked the page with its mode.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return ready ? <>{children}</> : null;
}

/**
 * A fixture for a still frame of overlay motion: the real component plays its real animation and
 * the page holds it at `atMs`. `prepare` opens the overlay when the screen does not open it itself.
 */
function HeldFrame({ children, overlay, atMs, prepare }: { children: ReactNode; overlay: string; atMs: number; prepare?: () => boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const started = performance.now();
    let frame = 0;
    const look = () => {
      if (prepare && !prepare()) {
        if (performance.now() - started < GIVE_UP_MS) frame = requestAnimationFrame(look);
        return;
      }
      const targets = Array.from(document.querySelectorAll(overlay));
      if (targets.length && holdAnimationsAt(targets, atMs) > 0) {
        root.current?.setAttribute('data-held', 'true');
        return;
      }
      if (performance.now() - started < GIVE_UP_MS) frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [atMs, overlay, prepare]);

  return (
    <MotionProvider>
      <AfterMount>
        <div ref={root} className="contents">
          {children}
        </div>
      </AfterMount>
    </MotionProvider>
  );
}

/** MG-37: the Share sheet rising, a bottom sheet under 600 and a dialog from 600. */
export function SheetRisingMid() {
  return (
    <HeldFrame overlay=".v3-sheet, .v3-scrim" atMs={SHEET_RISING_MS}>
      <M38Share />
    </HeldFrame>
  );
}

/** MG-38: the View menu growing from the View button. */
export function ViewMenuOpening() {
  const clicked = useRef(false);
  // The trigger is not in the page until the workspace has rendered, so this is tried each frame.
  const openViewMenu = useCallback(() => {
    if (document.querySelector('.v3-pop')) return true;
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"][aria-label^="View:"]');
    if (trigger && !clicked.current) {
      clicked.current = true;
      trigger.click();
    }
    return false;
  }, []);
  return (
    <HeldFrame overlay=".v3-pop" atMs={POPOVER_OPENING_MS} prepare={openViewMenu}>
      <M16ViewPopover />
    </HeldFrame>
  );
}
