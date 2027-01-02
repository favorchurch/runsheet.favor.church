import {
  CalendarDaysIcon,
  HomeIcon,
  MusicalNoteIcon,
  QueueListIcon,
} from '@heroicons/react/24/outline';
import type { ComponentType, SVGProps } from 'react';

export type DestinationId = 'home' | 'roster' | 'services' | 'songs';

export interface Destination {
  id: DestinationId;
  label: string;
  href: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

/** The three tabs everyone gets, in order. A service's runsheet opens from Services or Home. */
export const DESTINATIONS: readonly Destination[] = [
  { id: 'home', label: 'Home', href: '/', Icon: HomeIcon },
  { id: 'roster', label: 'Roster', href: '/roster', Icon: CalendarDaysIcon },
  { id: 'services', label: 'Services', href: '/services', Icon: QueueListIcon },
];

/** Songs has no tab. The Account window opens it (issue 766), and its page is still a destination for what is current. */
export const SONGS: Destination = { id: 'songs', label: 'Songs', href: '/songs', Icon: MusicalNoteIcon };

function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * The destination a path belongs to, for aria-current. An open service workspace (/services/123)
 * and the old /runsheet tab path (still a working link) both highlight Services. Anything else
 * (sign-in, legacy routes) has no current destination.
 */
export function destinationFor(pathname: string | null | undefined): DestinationId | null {
  const path = (pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (path === '/') return 'home';
  if (path === '/runsheet') return 'services';
  for (const { id, href } of [...DESTINATIONS, SONGS]) {
    if (href !== '/' && under(path, href)) return id;
  }
  return null;
}
