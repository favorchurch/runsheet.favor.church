'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';

/** A tap that never leads to a new page (a link the app handled itself) gives the body back after this. */
export const LEAVE_GIVE_UP_MS = 4000;

/** The mark RunsheetStage keeps in main for as long as a saved runsheet is on screen (saved.css). */
const SAVED_COPY_MARK = '.v3-rs-next';

const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT']);
/**
 * Sheets, dialogs, menus and toasts live in main too, and animate themselves. Their ghosts while closing are inert.
 * The update toast's wrapper (.v3-update, see UpdatePrompt) is one of them: it is the app's, not the page's.
 */
const OVERLAY = '.v3-scrim, .v3-sheet, .v3-toast, .v3-update, .v3-pop, [role="dialog"], [role="alertdialog"], [inert]';

const isOverlay = (el: Element) => el.matches(OVERLAY);
/** The page bar, the offline strip and the workspace bars. The read-first row under 900 is ReadingRow (.v3-ws-reading). */
const BAR = 'header, .v3-offline-strip, .v3-off-strip, .v3-bk-strip, .v3-wsbar, .v3-ws-reading';
/**
 * The boxes around the Table view's scroller (issue 520). Its header scrolls with the table, inside them, so they
 * are looked through: what they hold fades, the header and the strip do not.
 */
const GRID_FRAME = '.v3-bk, .v3-bk-box, .v3-bk-wrap, .v3-bk-lead';
const isBar = (el: Element) => el.matches(BAR);
/** A page, or a loading state standing in for one: not a bar, not an overlay. */
const isPage = (node: Node): node is Element => node instanceof Element && !SKIPPED_TAGS.has(node.tagName) && !isBar(node) && !isOverlay(node);

/** The display: contents wrapper MotionProvider puts around a workspace. It has no box, so the body is what it holds. */
const MOTION_WRAPPER = '[data-motion]';
/** The wrapper of the saved offline copy (see OfflinePage), around its workspace or its list of kept runsheets. */
const OFFLINE_PAGE = '.v3-off-page';
/** The offline workspace's wrapper (see OfflineWorkspace): its strip sits beside the workspace in it. */
const OFFLINE_WRAPPER = '.v3-off-ws';

/** What fades under a workspace root: everything but its bars. */
function workspaceBody(el: Element): Element[] {
  if (isBar(el)) return [];
  return el.matches(GRID_FRAME) ? Array.from(el.children).flatMap(workspaceBody) : [el];
}

/**
 * The elements of a page that fade through on navigation (SPEC 14.3 C2). The page bar, the workspace
 * bar and the offline strip are bars: they stay put and change in place. A workspace root keeps its
 * bars and fades what is under them. A motion wrapper or the offline wrapper is looked through to the
 * workspace it holds and never fades; nor does the offline page's wrapper, around a workspace or a list.
 */
function pageBodyElements(added: Element): Element[] {
  if (added.matches(OFFLINE_PAGE)) return Array.from(added.children).flatMap(pageBodyElements).filter(isPage);
  if (added.matches(OFFLINE_WRAPPER)) {
    return Array.from(added.children).filter((child) => child.matches(MOTION_WRAPPER)).flatMap(pageBodyElements).filter(isPage);
  }
  if (added.matches(MOTION_WRAPPER)) return Array.from(added.children).flatMap(pageBodyElements);
  if (added.classList.contains('v3-ws')) return Array.from(added.children).flatMap(workspaceBody);
  return [added];
}

/**
 * Marks each page body element React puts into main with data-fade, which shell.css turns into the
 * fade in. It runs before paint, so a body never shows at full opacity first. Only a page that
 * replaces another (a new route, or content replacing its loading state) is faded: a sheet, menu or
 * toast opening in main, or a section appearing, is not, and neither is a page already showing.
 * Nor is the fresh runsheet that takes the place of its saved copy at the same address: what is read
 * there stays on screen, and a fade would blank it for a moment (issue 653).
 * The marker stays: once the fade has played it changes nothing.
 */
function watchPageBody(main: HTMLElement, path: RefObject<string | null>): () => void {
  // The address of what main held before these records.
  let shownAt = path.current;
  const observer = new MutationObserver((records) => {
    const samePath = shownAt === path.current;
    shownAt = path.current;
    const removed = records.flatMap((record) => Array.from(record.removedNodes));
    if (!removed.some(isPage)) return;
    if (samePath && removed.some((node) => node instanceof Element && node.matches(SAVED_COPY_MARK))) return;
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (isPage(node) && node.parentElement === main) pageBodyElements(node).forEach((el) => el.setAttribute('data-fade', ''));
      }
    }
  });
  observer.observe(main, { childList: true });
  return () => observer.disconnect();
}

/** Whether a plain click opens another page of the app: not a new tab, a download, another site, an API route or the same path. */
function opensAnotherPage(event: MouseEvent<HTMLElement>, from: Location = window.location): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!anchor || anchor.hasAttribute('data-stays-on-page') || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return false;
  const url = new URL(anchor.href, from.href);
  return url.origin === from.origin && !url.pathname.startsWith('/api/') && url.pathname !== from.pathname;
}

/**
 * Fade through between pages (SPEC 14.3 C1 to C5, C13). The old body fades out from the tap
 * (data-leaving) and stays out until the path changes; a new body fades in when it is put into
 * main (data-fade, see watchPageBody). The bars are never part of it.
 */
export function usePageTransition(pathname: string | null, mainRef: RefObject<HTMLElement | null>) {
  const [leavingFrom, setLeavingFrom] = useState<string | null>(null);
  const timer = useRef<number>(0);

  // Set in the commit that brings the new page, before the observer hears of it.
  const path = useRef(pathname);
  useLayoutEffect(() => {
    path.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const main = mainRef.current;
    return main ? watchPageBody(main, path) : undefined;
  }, [mainRef]);

  // Derived, so the body is handed back in the same render that commits the new path.
  const leaving = leavingFrom !== null && leavingFrom === pathname;

  // The path has changed, so this tap is over. Coming back to the old path later (the Back button) is a
  // new navigation and must not find the old tap still waiting.
  useEffect(() => {
    if (leavingFrom === null || leavingFrom === pathname) return;
    window.clearTimeout(timer.current);
    setLeavingFrom(null);
  }, [leavingFrom, pathname]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (!opensAnotherPage(event)) return;
      setLeavingFrom(pathname);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setLeavingFrom(null), LEAVE_GIVE_UP_MS);
    },
    [pathname],
  );

  return { leaving, onClick };
}
