'use client';

import { PlayCircleIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Avatar, cx, RunsheetIcon, SidebarIcon, SkipLink } from '@/v3/ui';
import { AccountDialog } from './AccountDialog';
import { DESTINATIONS, destinationFor, type DestinationId } from './destinations';
import { usePageTransition } from './pageTransition';
import { railCookie } from './railPreference';
import { useServicesScrollReturn } from './scrollMemory';
import { ShellContext, type ShellContextValue } from './ShellContext';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { LiveNavScope, ReadLiveNav } from './liveNavigation';
import { useLiveNavigation } from './useLiveNavigation';
import type { ShellUser } from './shellUser';

export interface AppShellProps {
  user: ShellUser;
  children: ReactNode;
  /** Assignments that need a response. The Roster badge shows when this is 1 or more. */
  rosterCount?: number;
  /** Collapsed rail state read from the cookie on the server, so the first paint is right. */
  initialCollapsed?: boolean;
  /** Overrides the destination taken from the URL (fixtures render outside the real routes). */
  current?: DestinationId | null;
  homeCampus?: RunsheetCampusCode | null;
  /** Injected by the authenticated layout; static gallery fixtures omit the reader. */
  readLiveNav?: ReadLiveNav;
}

function countLabel(count: number): string {
  return count === 1 ? '1 needs a response' : `${count} need a response`;
}

type ActiveNavigation = DestinationId | 'live-runsheet' | null;

/**
 * The mark of the current destination (SPEC 14.3 C2, C5). One element per bar slides to the current
 * link on spatial-fast, and is the only thing in the bar that moves. The stylesheet reads --i.
 */
function NavMark({ current }: { current: ActiveNavigation }) {
  const index = current === 'live-runsheet' ? DESTINATIONS.length : DESTINATIONS.findIndex(({ id }) => id === current);
  return <span className="v3-mark" aria-hidden="true" data-none={index < 0 ? '' : undefined} style={{ '--i': Math.max(index, 0) } as CSSProperties} />;
}

function NavLinks({ current, rosterCount, liveHref }: { current: ActiveNavigation; rosterCount: number; liveHref: string | null }) {
  return (
    <>
      {DESTINATIONS.map(({ id, label, href, Icon, prefetch }) => (
        <Link
          key={id}
          href={href}
          // Not from the tab itself or an open service: each save there clears the router cache and
          // visible links prefetch again, which would render the whole tab once per save. `false` because
          // `undefined` is Next's automatic prefetch, not off. Links without `prefetch` stay automatic.
          prefetch={prefetch && current !== id && current !== 'live-runsheet'}
          className="v3-tab"
          title={label}
          aria-current={current === id ? 'page' : undefined}
        >
          <Icon aria-hidden="true" className="v3-ic-l" />
          <span className="v3-lbl">{label}</span>
          {id === 'roster' && rosterCount > 0 ? (
            <span className="v3-count" aria-label={countLabel(rosterCount)}>
              {rosterCount}
            </span>
          ) : null}
        </Link>
      ))}
      {liveHref ? (
        <Link
          href={liveHref}
          prefetch={false}
          className="v3-tab v3-tab-live"
          title="Live Runsheet"
          aria-current={current === 'live-runsheet' ? 'page' : undefined}
        >
          <PlayCircleIcon aria-hidden="true" className="v3-ic-l" />
          <span className="v3-lbl">Live Runsheet</span>
        </Link>
      ) : null}
    </>
  );
}

/**
 * App shell (SPEC sections 4 and 5): skip link, the deep green rail at 900 and up (collapsible to
 * 72), the bottom tab bar under 900, and one main landmark for the page. Pages render their own
 * header (PageHeader) and the only h1.
 */
export function AppShell({ user, children, rosterCount = 0, initialCollapsed = false, current, homeCampus = null, readLiveNav }: AppShellProps) {
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement>(null);
  const { leaving, onClick: onNavigate } = usePageTransition(pathname, mainRef);
  useServicesScrollReturn(pathname);
  const [override, setOverride] = useState<DestinationId | null>(null);
  const [scope, setLiveNavScope] = useState<LiveNavScope | null>(null);
  const activeScope = scope && scope.path === pathname ? scope : null;
  const liveHref = useLiveNavigation(readLiveNav, activeScope ? activeScope.campus : homeCampus, activeScope?.serviceId, pathname);
  const destination = current === undefined ? (override ?? destinationFor(pathname)) : current;
  const active = activeScope?.serviceId && liveHref === pathname ? 'live-runsheet' : destination;
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [accountOpen, setAccountOpen] = useState(false);

  const toggleRail = () => {
    const next = !collapsed;
    document.cookie = railCookie(next);
    setCollapsed(next);
  };

  const shell = useMemo<ShellContextValue>(() => ({ user, openAccount: () => setAccountOpen(true), setDestination: setOverride, setLiveNavScope }), [user]);
  const railLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <ShellContext.Provider value={shell}>
      <SkipLink />
      {/* The click handler only reads the tap, to start the old body fading out. It does not act on it. */}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div className={cx('v3-shell', collapsed && 'v3-rail-min')} onClick={onNavigate}>
        <aside className="v3-rail v3-chrome" aria-label="Sidebar">
          <div className="v3-brand-row">
            <span className="v3-brand">
              <RunsheetIcon onDark decorative />
              <span className="v3-brand-word v3-lbl">
                Runsheet{' '}
                <span className="v3-brand-sub">Studio</span>
              </span>
            </span>
            <button
              type="button"
              className="v3-rail-tog"
              aria-label={railLabel}
              title={railLabel}
              aria-expanded={!collapsed}
              onClick={toggleRail}
            >
              <SidebarIcon className="v3-ic" />
            </button>
          </div>
          <nav className="v3-nav" aria-label="Main">
            <NavLinks current={active} rosterCount={rosterCount} liveHref={liveHref} />
            <NavMark current={active} />
          </nav>
          <button
            type="button"
            className="v3-me"
            aria-haspopup="dialog"
            aria-label={`Account: ${user.name}`}
            onClick={() => setAccountOpen(true)}
          >
            <Avatar initials={user.initials} name={user.name} />
            <span className="v3-lbl" aria-hidden="true">
              <span className="v3-me-n">{user.name}</span>
              {user.campus ? <span className="v3-me-c">{user.campus}</span> : null}
            </span>
          </button>
        </aside>

        <main id="main" ref={mainRef} tabIndex={-1} className="v3-main" data-leaving={leaving ? '' : undefined}>
          {children}
        </main>

        <nav className="v3-tabbar v3-chrome" data-live-tab={liveHref ? '' : undefined} aria-label="Main">
          <NavLinks current={active} rosterCount={rosterCount} liveHref={liveHref} />
          <NavMark current={active} />
        </nav>
      </div>
      <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} user={user} />
    </ShellContext.Provider>
  );
}
