import {
  CalendarDaysIcon,
  DocumentTextIcon,
  HomeIcon,
  QueueListIcon,
} from '@heroicons/react/24/outline';
import type { ComponentType, SVGProps } from 'react';

export type DestinationId = 'home' | 'roster' | 'services' | 'runsheet';

export interface Destination {
  id: DestinationId;
  label: string;
  href: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  /**
   * Load the whole page ahead of the first tap, data included. Only the Runsheet tab: on a service
   * day it is the tab people open first, and its plan otherwise loads only after the tap.
   */
  prefetch?: true;
}

/** The four destinations everyone gets (SPEC section 5), in order. */
export const DESTINATIONS: readonly Destination[] = [
  { id: 'home', label: 'Home', href: '/', Icon: HomeIcon },
  { id: 'roster', label: 'Roster', href: '/roster', Icon: CalendarDaysIcon },
  { id: 'services', label: 'Services', href: '/services', Icon: QueueListIcon },
  { id: 'runsheet', label: 'Runsheet', href: '/runsheet', Icon: DocumentTextIcon, prefetch: true },
];

function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * The destination a path belongs to, for aria-current. Revision 6 (SPEC 13.1): an open service
 * workspace (/services/123) highlights the Runsheet tab, whichever entry was used, including its
 * No access state. A template is not a service: its workspace keeps Services highlighted through
 * the shell's override (useShellDestination). Anything else (sign-in, legacy routes) has no current
 * destination.
 */
export function destinationFor(pathname: string | null | undefined): DestinationId | null {
  const path = (pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (path === '/') return 'home';
  if (/^\/services\/\d+$/.test(path)) return 'runsheet';
  for (const { id, href } of DESTINATIONS) {
    if (href !== '/' && under(path, href)) return id;
  }
  return null;
}
