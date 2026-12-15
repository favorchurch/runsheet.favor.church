'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';

/** A tap that never leads to a new page (a link the app handled itself) gives the body back after this. */
export const LEAVE_GIVE_UP_MS = 4000;

const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT']);

/**
 * The elements of a page that fade through on navigation (SPEC 14.3 C2). The page bar, the workspace
 * bar and the offline strip are bars: they stay put and change in place. A workspace root keeps its
 * header and fades what is under it.
 */
function pageBodyElements(added: Element): Element[] {
  if (SKIPPED_TAGS.has(added.tagName) || added.tagName === 'HEADER' || added.classList.contains('v3-offline-strip')) return [];
  if (added.classList.contains('v3-ws')) return Array.from(added.children).filter((child) => child.tagName !== 'HEADER');
  return [added];
}

/**
 * Marks each page body element React puts into main with data-fade, which shell.css turns into the
 * fade in. It runs before paint, so a body never shows at full opacity first. Only elements that
 * were inserted get it, so a page that is already showing is never faded again. The marker stays:
 * once the fade has played it changes nothing.
 */
function watchPageBody(main: HTMLElement): () => void {
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (!(node instanceof Element) || node.parentElement !== main) continue;
        pageBodyElements(node).forEach((el) => el.setAttribute('data-fade', ''));
      }
    }
  });
  observer.observe(main, { childList: true });
  return () => observer.disconnect();
}

/** The path a plain click on this link takes inside the app, or null for anything else (new tab, download, other site, API). */
export function appNavigationPath(event: MouseEvent<HTMLElement>, from: Location = window.location): string | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return null;
  let url: URL;
  try {
    url = new URL(anchor.getAttribute('href') ?? '', from.href);
  } catch {
    return null;
  }
  if (url.origin !== from.origin || url.pathname.startsWith('/api/') || url.pathname === from.pathname) return null;
  return url.pathname;
}

/**
 * Fade through between pages (SPEC 14.3 C1 to C5, C13). The old body fades out from the tap
 * (data-leaving) and stays out until the path changes; a new body fades in when it is put into
 * main (data-fade, see watchPageBody). The bars are never part of it.
 */
export function usePageTransition(pathname: string | null, mainRef: RefObject<HTMLElement | null>) {
  const [leavingFrom, setLeavingFrom] = useState<string | null>(null);
  const timer = useRef<number>(0);

  useEffect(() => {
    const main = mainRef.current;
    return main ? watchPageBody(main) : undefined;
  }, [mainRef]);

  // Derived, so the body is handed back in the same render that commits the new path.
  const leaving = leavingFrom !== null && leavingFrom === pathname;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (!appNavigationPath(event)) return;
      setLeavingFrom(pathname);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setLeavingFrom(null), LEAVE_GIVE_UP_MS);
    },
    [pathname],
  );

  return { leaving, onClick };
}
