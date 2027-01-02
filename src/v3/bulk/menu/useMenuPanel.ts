'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { stickyBottom } from '../stickyTop';
import { MENU_MIN_HEIGHT, MENU_ROW_HEIGHT, placeMenu } from './placement';

/**
 * Moves a cell up by `by` pixels (down when negative) when a box around it, else the window, can scroll that far.
 * Says whether it did: a scroll that falls short would only move the cell without making the room, so only a
 * `partial` one goes as far as it can.
 */
function scrollCell(cell: HTMLElement, by: number, partial = false): boolean {
  const room = (at: number, most: number) => (by > 0 ? most - at : at);
  const want = Math.abs(by);
  // Each box that can scroll the cell, with how far it can go that way.
  const boxes: Array<[number, (move: number) => void]> = [];
  for (let box = cell.parentElement; box && box !== document.documentElement; box = box.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
    const el = box;
    boxes.push([room(el.scrollTop, el.scrollHeight - el.clientHeight), (move) => (el.scrollTop += move)]);
  }
  boxes.push([room(window.scrollY, document.documentElement.scrollHeight - window.innerHeight), (move) => window.scrollBy(0, move)]);
  const whole = boxes.find(([can]) => can >= want);
  if (whole) {
    whole[1](by);
    return true;
  }
  // As far as the box that goes furthest can go.
  const most = boxes.reduce((best, box) => (box[0] > best[0] ? box : best));
  if (!partial || most[0] < 1) return false;
  most[1](Math.sign(by) * Math.floor(most[0]));
  return true;
}

/**
 * Where the grid's menu panel floats beside its cell (issue 351 M3), for the cell menu and the block's: placed
 * before it shows and again whenever the cell or the window moves, focus on its first button, closed by a press
 * anywhere else. `bottomEdge` is the grid's measure of where a line stops showing at the bottom of the table.
 */
export function useMenuPanel(cell: () => HTMLElement | null, onClose: (refocus: boolean) => void, bottomEdge: (wrap: HTMLElement) => number) {
  const panel = useRef<HTMLElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight?: number; end?: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const bottomEdgeRef = useRef(bottomEdge);
  bottomEdgeRef.current = bottomEdge;

  // The cell is scrolled to make room for the menu once, as it opens: a later scroll is the person's own.
  const scrolledFor = useRef<HTMLElement | null>(null);
  const locate = useCallback(() => {
    const el = panel.current;
    const anchor = cell();
    if (!el || !anchor) return;
    // Its whole height, also while it scrolls inside a height of its own.
    const height = el.scrollHeight + el.offsetHeight - el.clientHeight;
    const size = { width: el.offsetWidth, height };
    const frame = anchor.closest<HTMLElement>('.v3-bk-wrap');
    // A frame with no size yet has no edge to keep to.
    const place = () =>
      placeMenu(anchor.getBoundingClientRect(), size, {
        width: window.innerWidth,
        height: Math.min(window.innerHeight, (frame && bottomEdgeRef.current(frame)) || window.innerHeight),
        top: frame ? stickyBottom(frame) : 0,
      });
    let next = place();
    // The menu is never drawn over its cell (M3). A cell nearly as tall as the window is scrolled to make room beside
    // it: up for room below it, else down for room above it. When no box can scroll that far, the menu scrolls inside
    // the roomier side's room; when that is under one row, the cell is scrolled (its top past the window if need be)
    // for one row.
    if (next.scroll && scrolledFor.current !== anchor) {
      scrolledFor.current = anchor;
      const { below, above } = next.scroll;
      const short = MENU_MIN_HEIGHT - MENU_ROW_HEIGHT;
      if (scrollCell(anchor, Math.ceil(below)) || scrollCell(anchor, -Math.ceil(above))) next = place();
      else if ((next.maxHeight ?? 0) < MENU_ROW_HEIGHT) {
        // The side that needs the shorter scroll first; when no box goes that far, as far as one can.
        const [first, second] = [Math.ceil(below - short), -Math.ceil(above - short)].sort((a, b) => Math.abs(a) - Math.abs(b));
        if ([false, true].some((partial) => scrollCell(anchor, first, partial) || scrollCell(anchor, second, partial))) next = place();
      }
    }
    const { top, left, maxHeight, end } = next;
    setPlace((prev) => (prev && prev.top === top && prev.left === left && prev.maxHeight === maxHeight && prev.end === end ? prev : { top, left, maxHeight, end }));
  }, [cell]);

  // Placed before it shows; placed again whenever the cell or the window moves.
  useLayoutEffect(() => {
    locate();
  });
  useEffect(() => {
    const onScroll = (event: Event) => {
      if (!panel.current?.contains(event.target as Node)) locate();
    };
    window.addEventListener('resize', locate);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', locate);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [locate]);

  // Focus lands on the first button once the menu is in place (it is hidden until then).
  const placed = place !== null;
  useEffect(() => {
    if (placed) panel.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [placed]);

  useEffect(() => {
    // A press anywhere else closes it; the colour swatches it opens are part of it.
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (panel.current?.contains(target) || target?.closest?.('.tc-pop')) return;
      onCloseRef.current(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  const style: CSSProperties = !place
    ? { visibility: 'hidden' }
    : place.end === undefined
      ? { top: place.top, left: place.left, maxHeight: place.maxHeight }
      : { bottom: window.innerHeight - place.end, left: place.left, maxHeight: place.maxHeight };
  return { panel, style };
}
