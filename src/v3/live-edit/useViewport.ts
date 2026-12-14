'use client';

import { useSyncExternalStore } from 'react';

/**
 * The two workspace bar rules SPEC 13.3 draws at sizes outside the stylesheet breakpoints (CSS
 * media queries here use only the section 4 widths): under 360 wide, and phone landscape (600 to
 * 899 wide, 560 or less high). Read from the browser; both are false on the server and first paint.
 */
/** The widest viewport below the 900 breakpoint (SPEC section 4). */
export const NARROW_MAX_WIDTH = 899;
const TINY_MAX_WIDTH = 359;
const LANDSCAPE_MIN_WIDTH = 600;
const LANDSCAPE_MAX_HEIGHT = 560;
const TINY = `(max-width: ${TINY_MAX_WIDTH}px)`;
const LANDSCAPE = `(min-width: ${LANDSCAPE_MIN_WIDTH}px) and (max-width: ${NARROW_MAX_WIDTH}px) and (max-height: ${LANDSCAPE_MAX_HEIGHT}px)`;

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const queries = [window.matchMedia(TINY), window.matchMedia(LANDSCAPE)];
  for (const query of queries) query.addEventListener('change', onChange);
  return () => {
    for (const query of queries) query.removeEventListener('change', onChange);
  };
}

function read(): string {
  if (typeof window.matchMedia !== 'function') return '';
  return `${window.matchMedia(TINY).matches ? 't' : ''}${window.matchMedia(LANDSCAPE).matches ? 'l' : ''}`;
}

export function useViewportFlags(): { tiny: boolean; landscape: boolean } {
  const flags = useSyncExternalStore(subscribe, read, () => '');
  return { tiny: flags.includes('t'), landscape: flags.includes('l') };
}
