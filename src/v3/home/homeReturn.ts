import { isOverlayStep, OVERLAY_STEP_EVENT } from '@/v3/ui/overlayHistory';

/**
 * Where a runsheet opened from Home goes back to, and the one-shot flag that tells Home it was
 * reached by going back (so it restores the card's scroll and focus) rather than by a fresh visit.
 */

/** The query a Home card adds to its runsheet link, so that runsheet's Back returns to Home. */
export const FROM_HOME = 'home';

/** The runsheet link of a Home card. */
export function homeServiceHref(id: number): string {
  return `/services/${id}?from=${FROM_HOME}`;
}

/** Whether a runsheet's search params say it was opened from Home. */
export function openedFromHome(from: string | string[] | null | undefined): boolean {
  return (Array.isArray(from) ? from[0] : from) === FROM_HOME;
}

/** Back from a runsheet: Home when it was opened from Home, otherwise Services. */
export function backTarget(fromHome: boolean): { href: string; label: string } {
  return fromHome ? { href: '/', label: 'Back to Home' } : { href: '/services', label: 'Back to Services' };
}

/**
 * Set when a Back or Forward step lands on Home ('/'), or when a runsheet's own Back returns there,
 * however long Home then takes to render, and consumed by the next Home mount. A link or nav tap to
 * Home never sets it, so those start at the top.
 */
let backToHome = false;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    // A Back that only closed a sheet on Home (issue 342) is not a step back to Home.
    if (isOverlayStep()) return;
    backToHome = window.location.pathname === '/';
  });
  // The overlay module may handle the same Back after this listener: it says so.
  window.addEventListener(OVERLAY_STEP_EVENT, () => {
    backToHome = false;
  });
}

/** Marks a step back to Home (also the test seam for a history step). */
export function markHistoryStep(landed = true) {
  backToHome = landed;
}

/** Reads and clears the flag. */
export function takeHistoryStep(): boolean {
  const landed = backToHome;
  backToHome = false;
  return landed;
}
