'use client';

import { DocumentTextIcon, PlayCircleIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useNavTrail } from './navTrail';
import { usePathname } from 'next/navigation';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ConnectAi as OwnConnectAi } from '@/connect-ai/own/react';
import { ConnectAi } from '@/connect-ai/react';
import { forgetKept } from '@/v3/draft/kept';
import { guardRouter } from '@/v3/draft/leave/guardRouter';
import { holdDevice, sayWhoIsIn, watchDevice } from '@/v3/offline/deviceTurn';
import { KeptLeaveDialog } from '@/v3/service-day/KeptLeaveDialog';
import { Avatar, cx, RunsheetIcon, SidebarIcon, SkipLink, Spinner } from '@/v3/ui';
import { RefusedShapes } from '@/v3/arrival/AccessGate';
import { clearCompareReturns } from '@/v3/workspace/compareReturn';
import { Welcome } from '@/v3/welcome/Welcome';
import { useOnline } from '@/v3/workspace/useOnline';
import { AccountDialog } from './AccountDialog';
import { AssistantDotContext, useConnectedAssistantsDot } from './ConnectedAssistantsSection';
import type { ConnectedAssistants } from './connectedAssistants';
import { DESTINATIONS, destinationFor, type DestinationId } from './destinations';
import { countText, useCountOnIcons } from './countIcons';
import { usePageTransition } from './pageTransition';
import { railCookie } from './railPreference';
import { ACCESS_ENDED, endAccess, keepAccess, startAccess, takeLayout, takeRead } from './readAccess';
import { useServicesScrollReturn } from './scrollMemory';
import { useFullLoad } from './useFullLoad';
import { LiveServicesContext, ShellContext, type ShellContextValue, type ShellPerson } from './ShellContext';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { LiveNavScope, ReadLiveNav, RunsheetNav } from './liveNavigation';
import { useLiveNavigation } from './useLiveNavigation';
import { useRosterCount } from './useRosterCount';
import { NOBODY_YET, type ShellUser } from './shellUser';

export interface AppShellProps {
  /** The signed-in person. While `pending`, the tabs work and the account place says "Signing in". */
  user: ShellUser;
  /** Who the gate let in on this load, for pages that show something kept on the device. */
  confirmed?: ShellPerson | null;
  /** ISO time the layout was read, which tells a refresh of it from the same one shown again. */
  readAt?: string;
  children: ReactNode;
  /** The page shown when it is not the browser's address: /signin shows the page that was asked for. */
  path?: string;
  /** Fixtures: the number on the Roster badge, which shows when it is 1 or more. */
  rosterCount?: number;
  /** The app: the badge and both icons follow the confirmed person's own roster (issue 654). */
  liveRosterCount?: boolean;
  /** Collapsed rail state read from the cookie on the server, so the first paint is right. */
  initialCollapsed?: boolean;
  /** Overrides the destination taken from the URL (fixtures render outside the real routes). */
  current?: ActiveNavigation | null;
  /** Where to look for a running service on pages that select none (Roster, the Runsheet tab). */
  homeCampus?: RunsheetCampusCode | null;
  /** Injected by the authenticated layout; static gallery fixtures pass a fixed reader. */
  readLiveNav?: ReadLiveNav;
  /** Offers Connect AI: in the rail at 900 and up, on the account sheet under it. */
  connectAi?: boolean;
  /** Uses the app's own sign-in button (1.3.0) instead of 1.1.0. */
  ownButton?: boolean;
  /** Server actions for listing and ending connected assistants. */
  assistants?: ConnectedAssistants;
  /** The one-time welcome for look and text size (issue 521). Only the app's layout asks for it. */
  welcome?: boolean;
}

/** Pages that name the campus to watch once they are on screen: until then it is not known. */
const PAGES_NAMING_A_CAMPUS = ['/', '/services'];

function countLabel(count: number): string {
  return count === 1 ? '1 needs a response' : `${count} need a response`;
}

/** The three destinations, or the fourth Runsheet link of the selected service. */
export type ActiveNavigation = DestinationId | 'runsheet';

/**
 * The mark of the current destination (SPEC 14.3 C2, C5). One element per bar slides to the current
 * link on spatial-fast, and is the only thing in the bar that moves. The stylesheet reads --i.
 */
function NavMark({ current, live }: { current: ActiveNavigation | null; live: boolean }) {
  const index = current === 'runsheet' ? DESTINATIONS.length : DESTINATIONS.findIndex(({ id }) => id === current);
  // The live Runsheet tab carries its own soft orange tile instead of the mark.
  const hidden = index < 0 || (current === 'runsheet' && live);
  return <span className="v3-mark" aria-hidden="true" data-none={hidden ? '' : undefined} style={{ '--i': Math.max(index, 0) } as CSSProperties} />;
}

const LIVE_NAME = 'Runsheet, service is live';
const NO_LIVE_IDS: readonly number[] = [];

/**
 * The rail (900 and up) always carries the Runsheet link (runsheet#280). With no selected service it
 * opens the Runsheet tab, today's service for the person's campus; the bottom bar keeps showing the
 * link only for a selected service (#243).
 */
const RUNSHEET_TAB: RunsheetNav = { href: '/runsheet', live: false, liveIds: [] };

function onVisibility(change: () => void): () => void {
  document.addEventListener('visibilitychange', change);
  return () => document.removeEventListener('visibilitychange', change);
}

function isRunsheetTab(pathname: string | null): boolean {
  return (pathname || '').split(/[?#]/)[0].replace(/\/+$/, '') === '/runsheet';
}

/**
 * A plain tap on the Runsheet link of the page already open stays on it, so the address keeps its
 * query (a runsheet opened from Home keeps Back to Home), and goes to the top as the same-address
 * navigation it replaces did. Other clicks behave as links.
 */
function stayOnCurrentPage(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (new URL(event.currentTarget.href, window.location.href).pathname !== window.location.pathname) return;
  event.preventDefault();
  window.scrollTo(0, 0);
}

function NavLinks({ current, rosterCount, runsheet, pending }: { current: ActiveNavigation | null; rosterCount: number; runsheet: RunsheetNav | null; pending?: boolean }) {
  const pathname = usePathname();
  return (
    <>
      {DESTINATIONS.map(({ id, label, href, Icon }) => (
        <Link
          key={id}
          href={href}
          // Nothing is loaded ahead for someone who is not let in yet.
          prefetch={pending ? false : undefined}
          className="v3-tab"
          title={label}
          aria-current={current === id ? 'page' : undefined}
        >
          <Icon aria-hidden="true" className="v3-ic-l" />
          <span className="v3-lbl">{label}</span>
          {id === 'roster' && rosterCount > 0 ? (
            <span className="v3-count" aria-label={countLabel(rosterCount)}>
              {countText(rosterCount)}
            </span>
          ) : null}
        </Link>
      ))}
      {runsheet ? (
        <Link
          href={runsheet.href}
          prefetch={false}
          onClick={stayOnCurrentPage}
          // Nothing is left behind by it, so unsaved changes are not asked about (issue 542).
          data-keeps-page={runsheet.href === pathname ? '' : undefined}
          className={cx('v3-tab', runsheet.live && 'v3-tab-live')}
          title={runsheet.live ? LIVE_NAME : 'Runsheet'}
          aria-label={runsheet.live ? LIVE_NAME : undefined}
          aria-current={current === 'runsheet' ? 'page' : undefined}
        >
          {runsheet.live ? (
            <span className="v3-live-ic">
              <PlayCircleIcon aria-hidden="true" className="v3-ic-l" />
              <i className="v3-live-dot" aria-hidden="true" />
            </span>
          ) : (
            <DocumentTextIcon aria-hidden="true" className="v3-ic-l" />
          )}
          <span className="v3-lbl">Runsheet</span>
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
export function AppShell({ user: signedIn, confirmed = null, readAt, children, path, rosterCount: fixedCount, liveRosterCount = false, initialCollapsed = false, current, homeCampus = null, readLiveNav, connectAi = false, ownButton = false, assistants, welcome = false }: AppShellProps) {
  // Both button versions register the same custom element name, so latch the first chosen version for this mount.
  const requestedButton: 'own' | 'legacy' | null = ownButton ? 'own' : connectAi ? 'legacy' : null;
  const [latchedButton, setLatchedButton] = useState<'own' | 'legacy' | null>(requestedButton);
  if (latchedButton === null && requestedButton !== null) setLatchedButton(requestedButton);
  const buttonMode = latchedButton ?? requestedButton;
  const { config: assistantDotConfig, refresh: refreshAssistantDot } = useConnectedAssistantsDot(
    buttonMode === 'own',
    assistants,
  );
  const assistantDot = useMemo(
    () => ({ config: assistantDotConfig, refresh: refreshAssistantDot }),
    [assistantDotConfig, refreshAssistantDot],
  );
  const address = usePathname();
  const pathname = path ?? address;
  // Every useRouter() under the shell asks before it loses unsaved changes (issue 542, D5).
  const router = useContext(AppRouterContext);
  const guardedRouter = useMemo(() => router && guardRouter(router), [router]);
  const mainRef = useRef<HTMLElement>(null);
  const { leaving, onClick: onNavigate } = usePageTransition(pathname, mainRef);
  useServicesScrollReturn(pathname);
  useNavTrail(pathname);
  const [override, setOverride] = useState<DestinationId | null>(null);
  const [scope, setLiveNavScope] = useState<LiveNavScope | null>(null);
  const activeScope = scope && scope.path === pathname ? scope : null;
  // A page that selects no service still shows a running one (runsheet#356): the live tab is on every
  // screen at every width. A page that names no campus (Roster) falls back to the person's home campus.
  // The fallback waits one tick after a navigation, so a page that does register its scope is read once, for that scope.
  const [settledPath, setSettledPath] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void Promise.resolve().then(() => { if (current) setSettledPath(pathname); });
    return () => { current = false; };
  }, [pathname]);
  // Until then the last campus read stands, so going from page to page never hides the live tab for a round trip.
  const lastCampus = useRef<RunsheetCampusCode | null>(null);
  const liveCampus = activeScope ? activeScope.campus ?? (activeScope.discover ? null : homeCampus) : settledPath === pathname ? homeCampus : lastCampus.current;
  useEffect(() => { lastCampus.current = liveCampus; }, [liveCampus]);
  const { nav: runsheet, answer } = useLiveNavigation(readLiveNav, liveCampus, activeScope?.serviceId, pathname, activeScope?.serviceId === undefined);
  const campusKnown = activeScope !== null || (!PAGES_NAMING_A_CAMPUS.includes(pathname ?? '') && settledPath === pathname);
  const destination = current === undefined ? (override ?? destinationFor(pathname)) : current;
  // A selected service whose scope matches this page makes Runsheet current, including the legacy
  // /runsheet path, where the destination alone would say Services.
  const selected = activeScope?.serviceId !== undefined;
  const active = current === undefined && runsheet && (selected || (runsheet.live && isRunsheetTab(pathname))) ? 'runsheet' : destination;
  const railRunsheet = runsheet ?? RUNSHEET_TAB;
  // In the rail the Runsheet tab's own page makes its link current, even before a service is chosen.
  const railActive = current === undefined && override === null && !runsheet && isRunsheetTab(pathname) ? 'runsheet' : active;
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [accountOpen, setAccountOpen] = useState(false);
  // Held here, above every page, so what one of them learns takes the saved copies away from all.
  // It starts from what was learned before this shell came (readAccess.ts).
  const [access, setAccess] = useState(() => startAccess(confirmed?.accessStamp, readAt));
  const { revokedBy, newest } = access;
  const revoke = useCallback((stamp: string | null, at?: string) => setAccess((was) => takeRead(was, stamp, at)), []);
  // With the stamp, as two servers can read in the same millisecond.
  const thisLayout = `${readAt} ${confirmed?.accessStamp}`;
  const [layoutRead, setLayoutRead] = useState(thisLayout);
  if (layoutRead !== thisLayout) {
    setLayoutRead(thisLayout);
    // In the render that takes the layout, so that a refused one is never drawn.
    setAccess((was) => takeLayout(was, confirmed?.accessStamp, readAt));
  }
  useLayoutEffect(() => keepAccess(access), [access]);

  // The device changed hands. Drawn before the browser paints, the page on screen included. From here on no layout,
  // page or answer of this document counts: it names nobody and mounts no page, only its shapes, until a full load.
  const end = useCallback(() => setAccess(endAccess()), []);
  useEffect(() => watchDevice(() => flushSync(end)), [end]);
  // Before anybody is let in, and while a sign-in starts by itself, there is no page of anyone to take away.
  const ended = revokedBy === ACCESS_ENDED && !signedIn.pending;
  const known = confirmed !== null;
  // In the commit that lets the person in, before the browser paints it and before the device is claimed.
  useLayoutEffect(() => {
    if (!signedIn.pending && !ended && !holdDevice(known)) end();
  }, [signedIn.pending, known, layoutRead, ended, end]);
  // A refused layout names nobody, so nobody is told of it.
  const letIn = signedIn.pending || ended || access.layoutRefused ? undefined : confirmed?.personId;
  useEffect(() => {
    if (letIn && readAt) sayWhoIsIn(letIn, readAt);
  }, [letIn, readAt]);

  // The page that went may just have left its draft to be kept. It would stop the full load and be asked about.
  useLayoutEffect(() => {
    if (ended) forgetKept();
  }, [ended]);

  // After the pages are gone, the compares this tab remembered go too.
  useEffect(() => {
    if (ended) clearCompareReturns();
  }, [ended]);

  // A layout older than the newest read, with another stamp, names nobody.
  const user = ended || (access.layoutRefused && confirmed?.accessStamp !== newest?.stamp) ? NOBODY_YET : signedIn;
  const countedPerson = liveRosterCount && !user.pending ? confirmed?.personId ?? null : null;
  const { count, report, refresh } = useRosterCount(countedPerson, pathname);
  useCountOnIcons(count, countedPerson);
  const rosterCount = user.pending ? 0 : fixedCount ?? count ?? 0;
  const rosterReports = useMemo(() => ({ report, refresh }), [report, refresh]);
  // Offline, a load would leave the app, so it waits, and so does a tab nobody looks at.
  const online = useOnline();
  const query = useContext(SearchParamsContext)?.toString() ?? '';
  const visible = useSyncExternalStore(onVisibility, () => document.visibilityState !== 'hidden', () => true);
  useFullLoad(ended && online && visible, `${address}?${query}`);

  const toggleRail = () => {
    const next = !collapsed;
    document.cookie = railCookie(next);
    setCollapsed(next);
  };

  const shell = useMemo<ShellContextValue>(() => ({ user, confirmed, revokedBy, newest, revoke, openAccount: () => setAccountOpen(true), setDestination: setOverride, setLiveNavScope, rosterCount: rosterReports }), [user, confirmed, revokedBy, newest, revoke, rosterReports]);
  const railLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <AppRouterContext.Provider value={guardedRouter}>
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
              <NavLinks current={railActive} rosterCount={rosterCount} runsheet={railRunsheet} pending={user.pending} />
              <NavMark current={railActive} live={railRunsheet.live} />
            </nav>
            {buttonMode === 'own' ? (
              <OwnConnectAi className="v3-connect-ai" variant={collapsed ? 'icon' : 'nav'} placement="right-start" config={assistantDotConfig} />
            ) : buttonMode === 'legacy' ? (
              <ConnectAi className="v3-connect-ai" variant={collapsed ? 'icon' : 'nav'} placement="right-start" />
            ) : null}
            {user.pending ? (
              <div className="v3-me" role="status">
                <span className="v3-avatar v3-av-pend" aria-hidden="true">
                  <Spinner />
                </span>
                <span className="v3-lbl">
                  <span className="v3-me-c">Signing in</span>
                </span>
              </div>
            ) : (
              <button
                type="button"
                className="v3-me"
                aria-haspopup="dialog"
                aria-label={`Account: ${user.name}`}
                onClick={() => setAccountOpen(true)}
              >
                <Avatar initials={user.initials} name={user.name} photo={user.photo} />
                <span className="v3-lbl" aria-hidden="true">
                  <span className="v3-me-n">{user.name}</span>
                  {user.campus ? <span className="v3-me-c">{user.campus}</span> : null}
                </span>
              </button>
            )}
          </aside>

          <main id="main" ref={mainRef} tabIndex={-1} className="v3-main" data-leaving={leaving ? '' : undefined}>
            {ended ? <RefusedShapes /> : <LiveServicesContext.Provider value={runsheet?.liveIds ?? NO_LIVE_IDS}>{children}</LiveServicesContext.Provider>}
          </main>

          <nav className="v3-tabbar v3-chrome" data-runsheet-tab={runsheet ? '' : undefined} aria-label="Main">
            <NavLinks current={active} rosterCount={rosterCount} runsheet={runsheet} pending={user.pending} />
            <NavMark current={active} live={runsheet?.live === true} />
          </nav>
        </div>
        {user.pending ? null : (
          <AssistantDotContext.Provider value={assistantDot}>
            <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} user={user} connectAi={buttonMode === 'legacy'} ownButton={buttonMode === 'own'} assistants={assistants} onSongs={destination === 'songs'} />
          </AssistantDotContext.Provider>
        )}
        {/* Here, not in the runsheet: it is asked on whatever screen follows the service with the changes (issue 670). */}
        {ended ? null : <KeptLeaveDialog onOpen={(id) => guardedRouter?.push('/services/' + id)} />}
        {welcome ? <Welcome path={pathname} live={campusKnown ? answer : 'unknown'} /> : null}
      </ShellContext.Provider>
    </AppRouterContext.Provider>
  );
}
