import { uiMotion } from '@/v3/ui/uiMotion';

/** Touch feedback for the assignment gestures (SPEC 14.12). Milliseconds on, then off, then on. */
export const HAPTIC = {
  /** Accept arms: the row is past the arm point. */
  arm: 12,
  /** Accept disarms: the finger came back. */
  disarm: 4,
  /** Accept commits: 8 ms, a 40 ms pause, 14 ms. */
  commit: [8, 40, 14],
  /** Decline threshold released. */
  decline: 8,
} as const;

export type HapticPattern = number | readonly number[];

/**
 * Vibrate where the browser lets a page. None in reduced motion. iPhone browsers do not expose
 * vibration to web pages, so this does nothing there (U3).
 */
export function haptic(pattern: HapticPattern, mode = uiMotion.mode): void {
  if (mode === 'reduced' || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(typeof pattern === 'number' ? pattern : [...pattern]);
  } catch {
    /* vibration refused: nothing to fall back to */
  }
}
