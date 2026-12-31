'use client';

import { usePathname } from 'next/navigation';
import type { MouseEvent } from 'react';
import { openedFromHome } from '@/v3/home/homeReturn';
import { AppShell } from '@/v3/shell/AppShell';
import type { ShellUser } from '@/v3/shell/shellUser';
import { ArrivalSkeleton } from './ArrivalSkeleton';
import { arrivalPage } from './page';

/** The shell's person while the sign-in or the access check runs. */
const NOBODY_YET: ShellUser = { name: '', initials: '', campus: '', pending: true };

/** The address a plain press would open in this tab, or null for anything else (a new tab, the skip link, another site). */
function pressedPath(event: MouseEvent): string | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = (event.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
  if (!anchor || anchor.getAttribute('href')?.startsWith('#')) return null;
  const url = new URL(anchor.href);
  return url.origin === window.location.origin ? url.pathname + url.search : null;
}

export interface ArrivalShellProps {
  /** Collapsed rail state read from the cookie on the server. */
  initialCollapsed?: boolean;
  /** The address asked for, with its query: a service opened from Home goes Back to Home. */
  asked?: string;
  /** The page to show, when it is not the browser's address (/signin). */
  path?: string;
  /** Takes a pressed tab instead of opening it: during the automatic sign-in, leaving would cut that off. */
  onPress?: (path: string) => void;
}

/**
 * The app before anybody is confirmed (issue 624): the real shell with working tabs, the asked page as grey
 * shapes, and "Signing in" where the person goes. It is given no person, no counts and no server action.
 */
export function ArrivalShell({ initialCollapsed, asked, path, onPress }: ArrivalShellProps) {
  const address = usePathname();
  const shown = arrivalPage(path ?? address ?? '/');
  const fromHome = openedFromHome(new URLSearchParams((path ?? asked ?? '').split('?')[1]).get('from'));
  const shell = (
    <AppShell user={NOBODY_YET} initialCollapsed={initialCollapsed} path={shown}>
      <ArrivalSkeleton path={shown} backHref={fromHome ? '/' : undefined} />
    </AppShell>
  );
  if (!onPress) return shell;
  return (
    // Capture, so the press is taken before the link acts on it. The keyboard's Enter arrives as a click too.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className="v3-ar-hold"
      onClickCapture={(event) => {
        const pressed = pressedPath(event);
        if (pressed === null) return;
        event.preventDefault();
        event.stopPropagation();
        onPress(pressed);
      }}
    >
      {shell}
    </div>
  );
}
