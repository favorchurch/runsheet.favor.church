'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react';
import type { DayService } from './day';

export interface ServiceTabsProps {
  services: readonly DayService[];
  openId: number;
  /** Services with changes that wait for Save. */
  unsaved: ReadonlySet<number>;
  /** The address that opens a service in the view on screen. */
  hrefOf: (channelId: number) => string;
  /** The open service's own tab was pressed (it leaves Compare). */
  onOpenPressed?: () => void;
  /** Runs just before a switch. */
  onSwitch?: () => void;
  /** Reads a service ahead, so that a switch to it shows at once. */
  preload?: (href: string) => void;
  /** A new reading of the open service: what was read ahead may have gone with the old one. */
  readAt?: string;
  offline?: boolean;
}

/** Next keeps a page read ahead for two minutes. It is read again a little after that, while someone is here. */
const PRELOAD_AGAIN_MS = 125_000;
/** On opening, once the page has settled. After a change is stored the pages are read again, but not at each of several Saves. */
const PRELOAD_FIRST_MS = 300;
const PRELOAD_AFTER_CHANGE_MS = 4_000;

/**
 * The services of the day at this venue (issue 670), in time order: "10AM | 4PM". Each is a link to that service in
 * the same view. With many of them the strip scrolls inside itself, the open one in view.
 */
export function ServiceTabs({ services, openId, unsaved, hrefOf, onOpenPressed, onSwitch, preload, readAt, offline = false }: ServiceTabsProps) {
  const strip = useRef<HTMLElement>(null);
  const ids = services.map((service) => service.channelId).join(',');

  // By hand: scrollIntoView would move the page too.
  useLayoutEffect(() => {
    const nav = strip.current;
    const open = nav?.querySelector<HTMLElement>('[aria-current]');
    if (!nav || !open) return;
    const box = nav.getBoundingClientRect();
    const tab = open.getBoundingClientRect();
    nav.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
  }, [ids, openId]);

  const latest = useRef({ services, hrefOf, preload });
  latest.current = { services, hrefOf, preload };
  const readAhead = (id: number) => latest.current.preload?.(latest.current.hrefOf(id));
  const reading = !offline && preload !== undefined;
  const firstRead = useRef(readAt);
  useEffect(() => {
    if (!reading) return;
    const all = () => {
      if (document.visibilityState !== 'visible') return;
      for (const { channelId } of latest.current.services) if (channelId !== openId) readAhead(channelId);
    };
    const start = window.setTimeout(all, readAt === firstRead.current ? PRELOAD_FIRST_MS : PRELOAD_AFTER_CHANGE_MS);
    const again = window.setInterval(all, PRELOAD_AGAIN_MS);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(again);
    };
  }, [reading, ids, openId, readAt]);

  const press = (event: MouseEvent, id: number) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (id === openId) {
      event.preventDefault();
      onOpenPressed?.();
    } else if (offline) event.preventDefault();
    else onSwitch?.();
  };

  return (
    <nav ref={strip} className="v3-day" aria-label="Services of this day">
      {services.map(({ channelId, text }) => {
        const open = channelId === openId;
        const ahead = open || !reading ? undefined : () => readAhead(channelId);
        return (
          <Link
            key={channelId}
            href={hrefOf(channelId)}
            prefetch={false}
            scroll={false}
            className="v3-day-tab"
            aria-current={open ? 'page' : undefined}
            aria-disabled={(offline && !open) || undefined}
            aria-label={unsaved.has(channelId) ? text + ', unsaved changes' : undefined}
            title={offline && !open ? 'Needs a connection' : undefined}
            onClick={(event) => press(event, channelId)}
            onPointerEnter={ahead}
            onFocus={ahead}
          >
            {text}
            {unsaved.has(channelId) ? <i className="v3-day-dot" aria-hidden="true" /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
