'use client';

import { useSyncExternalStore } from 'react';

/**
 * The two workspace bar rules SPEC 13.3 draws at sizes outside the stylesheet breakpoints (CSS
 * media queries here use only the section 4 widths): under 360 wide, and phone landscape (600 to
 * 899 wide, 560 or less high). Read from the browser; both are false on the server and first paint.
 */
const TINY = '(max-width: 359px)';
const LANDSCAPE = '(min-width: 600px) and (max-width: 899px) and (max-height: 560px)';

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
