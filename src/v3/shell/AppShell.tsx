'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { Avatar, cx, RunsheetIcon, SidebarIcon, SkipLink } from '@/v3/ui';
import { AccountDialog } from './AccountDialog';
import { DESTINATIONS, destinationFor, type DestinationId } from './destinations';
import { railCookie } from './railPreference';
import { ShellContext, type ShellContextValue } from './ShellContext';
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
}

function countLabel(count: number): string {
  return count === 1 ? '1 needs a response' : `${count} need a response`;
}

function NavLinks({ current, rosterCount }: { current: DestinationId | null; rosterCount: number }) {
  return (
    <>
      {DESTINATIONS.map(({ id, label, href, Icon }) => (
        <Link
          key={id}
          href={href}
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
    </>
  );
}

/**
 * App shell (SPEC sections 4 and 5): skip link, the deep green rail at 900 and up (collapsible to
 * 72), the bottom tab bar under 900, and one main landmark for the page. Pages render their own
 * header (PageHeader) and the only h1.
 */
export function AppShell({ user, children, rosterCount = 0, initialCollapsed = false, current }: AppShellProps) {
  const pathname = usePathname();
  const [override, setOverride] = useState<DestinationId | null>(null);
  const active = current === undefined ? (override ?? destinationFor(pathname)) : current;
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [accountOpen, setAccountOpen] = useState(false);

  const toggleRail = () => {
    const next = !collapsed;
    document.cookie = railCookie(next);
    setCollapsed(next);
  };

  const shell = useMemo<ShellContextValue>(() => ({ user, openAccount: () => setAccountOpen(true), setDestination: setOverride }), [user]);
  const railLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <ShellContext.Provider value={shell}>
      <SkipLink />
      <div className={cx('v3-shell', collapsed && 'v3-rail-min')}>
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
            <NavLinks current={active} rosterCount={rosterCount} />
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

        <main id="main" tabIndex={-1} className="v3-main">
          {children}
        </main>

        <nav className="v3-tabbar v3-chrome" aria-label="Main">
          <NavLinks current={active} rosterCount={rosterCount} />
        </nav>
      </div>
      <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} user={user} />
    </ShellContext.Provider>
  );
}
