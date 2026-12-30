'use client';

import { useEffect } from 'react';

/** Above this the badge says "99+". */
const MOST = 99;

export function countText(count: number): string {
  return count > MOST ? `${MOST}+` : String(count);
}

/* ---------- installed app icon ---------- */

interface Badging {
  setAppBadge?: (count: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
}

/**
 * The number on the installed app's icon, where the browser has the Badging API. Nothing is asked of the
 * person: a browser that wants a permission first shows no number. 0 takes it away.
 */
export function setAppIconCount(count: number): void {
  if (typeof navigator === 'undefined') return;
  const badging = navigator as Badging;
  try {
    void (count > 0 ? badging.setAppBadge?.(count) : badging.clearAppBadge?.())?.catch(() => undefined);
  } catch {
    // A browser that refuses shows no number.
  }
}

/* ---------- browser tab icon ---------- */

/** The page's own icon address, kept on its link while the numbered icon is in its place. */
const PLAIN = 'data-plain-icon';
/** Badge height and font size, in the units of the icon's 320 square. */
const BADGE_H = 184;
const FONT = 156;
const WIDTHS = [184, 236];

/** The icon's own SVG with the badge drawn over its lower right corner. Above 9 it says "9+", so the logo stays in sight. */
export function numberedIcon(svg: string, count: number, fill: string, ink: string): string {
  const text = count > 9 ? '9+' : String(count);
  const width = WIDTHS[text.length - 1];
  const x = 320 - width;
  const y = 320 - BADGE_H;
  const badge =
    `<rect x="${x}" y="${y}" width="${width}" height="${BADGE_H}" rx="${BADGE_H / 2}" fill="${fill}"/>` +
    `<text x="${x + width / 2}" y="${y + BADGE_H / 2 + FONT * 0.36}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${FONT}" fill="${ink}">${text}</text>`;
  const end = svg.lastIndexOf('</svg>');
  return `data:image/svg+xml,${encodeURIComponent(svg.slice(0, end) + badge + svg.slice(end))}`;
}

const plainIcons = new Map<string, Promise<string | null>>();

/** The icon file's text, read once per load, or null when it is not an SVG that could be read. */
function plainIcon(href: string): Promise<string | null> {
  let icon = plainIcons.get(href);
  if (!icon) {
    icon = fetch(href)
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => (text?.includes('</svg>') ? text : null))
      .catch(() => null);
    plainIcons.set(href, icon);
    // One that could not be read is asked for again next time.
    void icon.then((text) => text ?? plainIcons.delete(href));
  }
  return icon;
}

const tabIcons = () => [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')];

function restore(link: HTMLLinkElement) {
  const plain = link.getAttribute(PLAIN);
  if (plain === null) return;
  link.setAttribute('href', plain);
  link.removeAttribute(PLAIN);
}

/** Draws the count on the browser tab's icon while it is above 0. Returns the way back to the normal icon. */
export function showTabIconCount(count: number): () => void {
  if (count <= 0) return () => undefined;
  let live = true;
  const style = getComputedStyle(document.documentElement);
  const fill = style.getPropertyValue('--count-bg').trim();
  const ink = style.getPropertyValue('--count-ink').trim();
  const draw = () => {
    for (const link of tabIcons()) {
      const plain = link.getAttribute(PLAIN) ?? link.getAttribute('href');
      if (!plain || link.hasAttribute(PLAIN)) continue;
      void plainIcon(plain).then((svg) => {
        if (!live || !svg || !link.isConnected || link.getAttribute('href') !== plain) return;
        link.setAttribute(PLAIN, plain);
        link.setAttribute('href', numberedIcon(svg, count, fill, ink));
      });
    }
  };
  draw();
  // Next puts new icon links in with each page.
  const observer = new MutationObserver(draw);
  observer.observe(document.head, { childList: true });
  return () => {
    live = false;
    observer.disconnect();
    tabIcons().forEach(restore);
  };
}

/** Keeps both icons at this count. Null is not known: the tab icon is the normal one. */
export function useCountOnIcons(count: number | null, personId: number | null): void {
  // Until this load knows the number, the app icon must not show one somebody else left there.
  useEffect(() => {
    if (personId !== null) setAppIconCount(0);
  }, [personId]);
  useEffect(() => {
    if (count === null) return;
    setAppIconCount(count);
    return showTabIconCount(count);
  }, [count]);
}
