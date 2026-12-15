'use client';

import { useSyncExternalStore } from 'react';

/**
 * The workspace bar rules SPEC 13.3 and 14.21 draw at sizes outside the stylesheet breakpoints (CSS
 * media queries here use only the section 4 widths): under 360 wide, phone landscape (600 to 899 wide,
 * 560 or less high), and under 900. Read from the browser. On the server and the first paint nothing is
 * known (narrow is undefined) and the workspace renders what the stylesheet then picks between.
 */
/** The widest viewport below the 900 breakpoint (SPEC section 4). */
export const NARROW_MAX_WIDTH = 899;
const TINY_MAX_WIDTH = 359;
const LANDSCAPE_MIN_WIDTH = 600;
const LANDSCAPE_MAX_HEIGHT = 560;
/** The reordering bar leaves its count out under 420 px (SPEC 14.20 S3). A media query cannot say so in CSS: it may only use the SPEC section 4 widths. */
const SLIM_MAX_WIDTH = 419;
const TINY = `(max-width: ${TINY_MAX_WIDTH}px)`;
const SLIM = `(max-width: ${SLIM_MAX_WIDTH}px)`;
const NARROW = `(max-width: ${NARROW_MAX_WIDTH}px)`;
const LANDSCAPE = `(min-width: ${LANDSCAPE_MIN_WIDTH}px) and (max-width: ${NARROW_MAX_WIDTH}px) and (max-height: ${LANDSCAPE_MAX_HEIGHT}px)`;

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const queries = [window.matchMedia(TINY), window.matchMedia(SLIM), window.matchMedia(LANDSCAPE), window.matchMedia(NARROW)];
  // Safari before 14 only has the deprecated addListener.
  for (const query of queries) {
    if (query.addEventListener) query.addEventListener('change', onChange);
    else query.addListener(onChange);
  }
  return () => {
    for (const query of queries) {
      if (query.removeEventListener) query.removeEventListener('change', onChange);
      else query.removeListener(onChange);
    }
  };
}

/** t tiny, s slim (under 420), l landscape, n under 900, w 900 and up (also when the browser cannot tell). Empty: not known yet. */
function read(): string {
  if (typeof window.matchMedia !== 'function') return 'w';
  return `${window.matchMedia(TINY).matches ? 't' : ''}${window.matchMedia(SLIM).matches ? 's' : ''}${window.matchMedia(LANDSCAPE).matches ? 'l' : ''}${window.matchMedia(NARROW).matches ? 'n' : 'w'}`;
}

export function useViewportFlags(): { tiny: boolean; slim: boolean; landscape: boolean; narrow: boolean | undefined } {
  const flags = useSyncExternalStore(subscribe, read, () => '');
  return { tiny: flags.includes('t'), slim: flags.includes('s'), landscape: flags.includes('l'), narrow: flags === '' ? undefined : flags.includes('n') };
}
