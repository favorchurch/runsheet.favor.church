'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { activityAway, clampScale, fitScale, pinchScale, scrollAfterZoom, snapScale, wheelScale } from './zoomModel';
import { useZoom, type ZoomStore } from './zoomStore';

/** The custom property the Activity pin toggle reads to keep its 100% size while the table is zoomed in (Z4). */
const PIN_ZOOM = '--v3-bk-pin-zoom';
/** One over the scale: the table's own lengths that stand for lengths outside it are multiplied by it (issue 520). */
const INVERSE = '--v3-bk-inv';
/** What the scroller holds above the table, which is not the table's to zoom (issue 520). */
const OUTSIDE = '.v3-bk-lead, .v3-bk-strip';

const outsideTable = (target: EventTarget | null) => target instanceof Element && target.closest(OUTSIDE) !== null;

/** How far down its scroll the table starts: the header, the notice strip, Key roles and the position bar. */
function heightAbove(table: HTMLElement): number {
  let height = 0;
  for (let el = table.previousElementSibling; el; el = el.previousElementSibling) height += (el as HTMLElement).offsetHeight;
  return height;
}

interface Point {
  x: number;
  y: number;
}

/** Safari's trackpad pinch: a gesture event with the pinch's own scale, not a Ctrl+wheel. */
interface GestureEventLike extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}

const midpoint = (a: Touch, b: Touch): Point => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
const gapBetween = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

/**
 * Zoom for the grid (issue 351, Z1 to Z6). Two-finger pinch, trackpad pinch and Ctrl+scroll scale only the table,
 * from the whole table fitting the screen to 200%; the header, nav, tools and bottom bar are outside it and keep
 * their size. The table is scaled with CSS zoom, so its sticky header row and Activity column stay pinned at every
 * scale. The point under the fingers or the pointer stays under them. The header and Key roles are inside the same
 * scroller (issue 520): they are not scaled. Ctrl+scroll over them is the browser's; a pinch over them does nothing,
 * since the scroller takes pans only.
 *
 * Scale and the pin live in the visit's store; the grid is the only thing that changes the table, so what the
 * pill asks for through the store is applied here too. onChange runs after the table's size or scroll changed.
 * It returns whether Activity is pinned, for the table's attribute.
 */
export function useTableZoom({
  wrapRef,
  tableRef,
  store,
  onChange,
}: {
  wrapRef: RefObject<HTMLDivElement | null>;
  tableRef: RefObject<HTMLTableElement | null>;
  store: ZoomStore;
  onChange: () => void;
}) {
  const applied = useRef(1);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  /**
   * The scale at which the whole table fits: measured at 100%, since that is the table's own width. A smaller
   * table clamps the frame's scroll while it is measured, so the position is put back.
   */
  const fit = useCallback(() => {
    const wrap = wrapRef.current;
    const table = tableRef.current;
    if (!wrap || !table) return 1;
    const { scrollLeft, scrollTop } = wrap;
    const zoom = table.style.zoom;
    table.style.zoom = '';
    const natural = table.offsetWidth;
    table.style.zoom = zoom;
    wrap.scrollLeft = scrollLeft;
    wrap.scrollTop = scrollTop;
    return fitScale(wrap.clientWidth, natural);
  }, [wrapRef, tableRef]);

  /** Activity is out of view: the pin is off and the sideways scroll is past it (C21). */
  const syncAway = useCallback(() => {
    const wrap = wrapRef.current;
    const head = tableRef.current?.querySelector('thead th');
    if (!wrap || !head) return;
    // Pinned, Activity is never away: nothing to measure.
    if (store.get().pinned) return store.setAway(false);
    store.setAway(activityAway(false, wrap.scrollLeft, head.getBoundingClientRect().width));
  }, [wrapRef, tableRef, store]);

  const apply = useCallback(
    (requested: number, focus?: Point) => {
      const wrap = wrapRef.current;
      const table = tableRef.current;
      if (!wrap || !table) return;
      const next = clampScale(requested, fit());
      const before = applied.current;
      if (next !== before) {
        const rect = wrap.getBoundingClientRect();
        const { scrollLeft, scrollTop } = wrap;
        const above = heightAbove(table);
        const x = focus ? focus.x - rect.left : 0;
        // Without a pointer, the top of what shows of the table stays, and a header still on screen does not move.
        const y = focus ? focus.y - rect.top : Math.max(0, above - scrollTop);
        applied.current = next;
        table.style.zoom = next === 1 ? '' : String(next);
        table.style.setProperty(PIN_ZOOM, String(1 / Math.max(1, next)));
        table.style.setProperty(INVERSE, String(1 / next));
        // The position bar above the table is thinner once every column fits: what is above is read again.
        onChangeRef.current();
        wrap.scrollLeft = scrollAfterZoom(scrollLeft, x, before, next);
        wrap.scrollTop = scrollAfterZoom(scrollTop, y, before, next, above, heightAbove(table));
        syncAway();
        onChangeRef.current();
      }
      store.setScale(next);
    },
    [wrapRef, tableRef, store, fit, syncAway],
  );

  // What the visit remembers is applied when the grid appears; a pill's reset, or a screen that got narrower, later.
  useLayoutEffect(() => {
    apply(store.get().scale);
    return store.subscribe(() => {
      if (store.get().scale !== applied.current) apply(store.get().scale);
    });
  }, [store, apply]);

  const pinned = useZoom(store, (view) => view.pinned);
  // The pin's choice moves Activity: where the screen is across the columns is read again.
  useLayoutEffect(() => {
    syncAway();
    onChangeRef.current();
  }, [pinned, syncAway]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    // Ctrl+scroll, and the trackpad pinch that Chrome and Firefox send as Ctrl+wheel. A pinch starts with steps
    // smaller than the snap to 100%: they add up here until they are not.
    let running = 1;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || outsideTable(event.target)) return;
      event.preventDefault();
      if (snapScale(running) !== applied.current) running = applied.current;
      running = wheelScale(running, event.deltaY, event.deltaMode);
      apply(running, { x: event.clientX, y: event.clientY });
      // Held at an end of the range, the next step starts from there.
      if (snapScale(running) !== applied.current) running = applied.current;
    };

    // Two fingers on the table. They are the pinch; one finger still scrolls.
    let pinch: { gap: number; scale: number } | null = null;
    const fingers = (event: TouchEvent): [Touch, Touch] | null =>
      event.touches.length === 2 && [event.touches[0], event.touches[1]].every(({ target }) => wrap.contains(target as Node) && !outsideTable(target))
        ? [event.touches[0], event.touches[1]]
        : null;
    const endPinch = () => {
      pinch = null;
      wrap.removeAttribute('data-pinch');
    };
    const onTouchStart = (event: TouchEvent) => {
      const two = fingers(event);
      if (!two) return endPinch();
      pinch = { gap: gapBetween(...two), scale: applied.current };
      // Scrolling stops for the pinch, whether or not the browser still lets the move be cancelled.
      wrap.setAttribute('data-pinch', '');
    };
    const onTouchMove = (event: TouchEvent) => {
      const two = fingers(event);
      if (!pinch || !two) return;
      if (event.cancelable) event.preventDefault();
      apply(pinchScale(pinch.scale, pinch.gap, gapBetween(...two)), midpoint(...two));
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) endPinch();
    };

    // Safari sends a trackpad pinch as gesture events, and a pinch on a phone as these too after the touches.
    let gesture: number | null = null;
    const onGestureStart = (event: Event) => {
      if (outsideTable(event.target)) return;
      event.preventDefault();
      if (!pinch) gesture = applied.current;
    };
    const onGestureChange = (event: Event) => {
      if (gesture === null && outsideTable(event.target)) return;
      event.preventDefault();
      if (gesture === null) return;
      const { scale, clientX, clientY } = event as GestureEventLike;
      apply(gesture * scale, { x: clientX, y: clientY });
    };
    const onGestureEnd = () => {
      gesture = null;
    };

    wrap.addEventListener('wheel', onWheel, { passive: false });
    wrap.addEventListener('touchstart', onTouchStart, { passive: true });
    wrap.addEventListener('touchmove', onTouchMove, { passive: false });
    wrap.addEventListener('touchend', onTouchEnd);
    wrap.addEventListener('touchcancel', onTouchEnd);
    wrap.addEventListener('gesturestart', onGestureStart);
    wrap.addEventListener('gesturechange', onGestureChange);
    wrap.addEventListener('gestureend', onGestureEnd);
    wrap.addEventListener('scroll', syncAway, { passive: true });
    // A screen that got narrower lifts the smallest scale: a table that no longer fits at its scale is brought back.
    const resized = () => apply(store.get().scale);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resized) : null;
    observer?.observe(wrap);
    window.addEventListener('resize', resized);
    return () => {
      wrap.removeEventListener('wheel', onWheel);
      wrap.removeEventListener('touchstart', onTouchStart);
      wrap.removeEventListener('touchmove', onTouchMove);
      wrap.removeEventListener('touchend', onTouchEnd);
      wrap.removeEventListener('touchcancel', onTouchEnd);
      wrap.removeEventListener('gesturestart', onGestureStart);
      wrap.removeEventListener('gesturechange', onGestureChange);
      wrap.removeEventListener('gestureend', onGestureEnd);
      wrap.removeEventListener('scroll', syncAway);
      window.removeEventListener('resize', resized);
      observer?.disconnect();
      endPinch();
    };
  }, [wrapRef, apply, syncAway, store]);

  return pinned;
}
