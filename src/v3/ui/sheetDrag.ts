import { flushSync } from 'react-dom';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { uiMotion } from './uiMotion';

/**
 * Drag a bottom sheet down by its header (SPEC 14.3 C8). The sheet follows the finger. Released
 * past 30% of its height, or flicked down fast, it leaves. Otherwise it springs back.
 */

/** Released further down than this share of the sheet's height, it closes. */
export const SHEET_DISMISS_FRACTION = 0.3;
/** A flick faster than this (px/s) closes it... */
export const SHEET_FLICK_SPEED = 700;
/** ...once it has moved at least this far, so a tap that jitters does not count as a flick. */
export const SHEET_FLICK_MIN_TRAVEL = 24;
/** Dragged up, the sheet follows at 15% of the finger. */
export const SHEET_UP_RESISTANCE = 0.15;
/** A dismissed sheet travels this far past its own height. */
export const SHEET_EXIT_PAD = 24;
/** The scrim thins as the sheet goes down, to no less than a quarter. */
export const SHEET_SCRIM_FLOOR = 0.25;
const SHEET_SCRIM_FADE = 0.8;
/** Velocity is read from the last 100 ms of finger travel. */
export const VELOCITY_WINDOW_MS = 100;

export interface DragSample {
  /** Event time in ms. */
  t: number;
  y: number;
}

/** Where the sheet is drawn for a finger travel (px, positive is down). */
export function sheetOffset(travel: number): number {
  return travel < 0 ? travel * SHEET_UP_RESISTANCE : travel;
}

export function sheetScrimOpacity(offset: number, height: number): number {
  if (!(height > 0)) return 1;
  return Math.min(1, Math.max(SHEET_SCRIM_FLOOR, 1 - (offset / height) * SHEET_SCRIM_FADE));
}

/** Release velocity in px/s (positive is down) from the samples inside the last 100 ms. */
export function releaseVelocity(samples: readonly DragSample[]): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  const first = samples.find((sample) => last.t - sample.t <= VELOCITY_WINDOW_MS);
  if (!first || last.t <= first.t) return 0;
  const speed = ((last.y - first.y) / (last.t - first.t)) * 1000;
  return Number.isFinite(speed) ? speed : 0;
}

export interface DismissInput {
  /** How far down the sheet is drawn (px). */
  offset: number;
  height: number;
  /** Release velocity in px/s, positive down. */
  velocity: number;
}

/** True when the release closes the sheet. */
export function sheetDismissDecision({ offset, height, velocity }: DismissInput): boolean {
  if (!(height > 0) || !(offset > 0)) return false;
  const speed = Number.isFinite(velocity) ? velocity : 0;
  return offset > height * SHEET_DISMISS_FRACTION || (speed > SHEET_FLICK_SPEED && offset >= SHEET_FLICK_MIN_TRAVEL);
}

const INTERACTIVE = 'button, a, input, select, textarea, [role="button"]';
const MAX_SAMPLES = 12;

export interface SheetDragOptions {
  open: boolean;
  /** Dragging is on for a bottom sheet only: under 600 and not a full-screen panel. */
  enabled(): boolean;
  panelRef: RefObject<HTMLElement | null>;
  scrimRef: RefObject<HTMLElement | null>;
  /** Close the sheet. The sheet has already left the screen, so no exit plays. */
  onDismiss(): void;
  /** Set just before onDismiss: the caller skips its own exit, and clears it if the sheet stays open. */
  dismissedRef: { current: boolean };
}

export interface SheetDragHandlers {
  onPointerDown(event: ReactPointerEvent<HTMLElement>): void;
  onPointerMove(event: ReactPointerEvent<HTMLElement>): void;
  onPointerUp(event: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel(event: ReactPointerEvent<HTMLElement>): void;
}

interface Drag {
  id: number;
  startY: number;
  moved: boolean;
  samples: DragSample[];
}

export function useSheetDrag(options: SheetDragOptions): SheetDragHandlers {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const drag = useRef<Drag | null>(null);
  const spring = useRef<{ stop(): void } | null>(null);
  const offset = useRef(0);

  const draw = (value: number) => {
    const { panelRef, scrimRef } = latest.current;
    const panel = panelRef.current;
    if (!panel?.isConnected) return;
    offset.current = value;
    panel.style.translate = `0 ${value}px`;
    const scrim = scrimRef.current;
    if (scrim) scrim.style.opacity = String(sheetScrimOpacity(value, panel.offsetHeight));
  };

  const clear = () => {
    offset.current = 0;
    const { panelRef, scrimRef } = latest.current;
    if (panelRef.current) panelRef.current.style.translate = '';
    if (scrimRef.current) scrimRef.current.style.opacity = '';
  };

  const stopSpring = () => {
    spring.current?.stop();
    spring.current = null;
  };

  const settle = (to: number, velocity: number, done: () => void) => {
    stopSpring();
    const goes = to !== 0;
    spring.current = uiMotion.springTo({
      from: offset.current,
      to,
      velocity,
      name: goes ? 'effectsSlow' : 'spatialFast',
      set: draw,
      done: () => {
        spring.current = null;
        done();
      },
    });
  };

  // A sheet that closes by any other route, or unmounts, drops what the drag left on it.
  useEffect(() => {
    if (options.open) return;
    stopSpring();
    drag.current = null;
    offset.current = 0;
    // stopSpring and offset are refs: nothing here changes between renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.open]);
  useEffect(() => stopSpring, []);

  const dismiss = () => {
    const state = latest.current;
    state.dismissedRef.current = true;
    const scrim = state.scrimRef.current;
    if (scrim) scrim.style.opacity = '0';
    flushSync(() => state.onDismiss());
    // The owner kept the sheet open (an unsaved-changes guard): bring it back instead of leaving it off screen.
    if (latest.current.open) {
      state.dismissedRef.current = false;
      if (scrim) scrim.style.opacity = String(SHEET_SCRIM_FLOOR);
      settle(0, 0, clear);
    }
  };

  const release = (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const active = drag.current;
    if (!active || event.pointerId !== active.id) return;
    drag.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* the pointer was not captured */
    }
    if (!active.moved) return;
    const panel = latest.current.panelRef.current;
    const height = panel?.offsetHeight ?? 0;
    if (!cancelled) active.samples.push({ t: event.timeStamp, y: event.clientY });
    const velocity = releaseVelocity(active.samples);
    const goes = !cancelled && sheetDismissDecision({ offset: offset.current, height, velocity });
    if (goes) settle(height + SHEET_EXIT_PAD, velocity, dismiss);
    else settle(0, velocity, clear);
  };

  return {
    onPointerDown(event) {
      const state = latest.current;
      if (!state.enabled() || !state.open || (event.pointerType === 'mouse' && event.button !== 0)) return;
      if (drag.current || (event.target as Element).closest(INTERACTIVE)) return;
      // Grabbing a sheet that is still settling takes it from where it is.
      stopSpring();
      drag.current = { id: event.pointerId, startY: event.clientY - (offset.current < 0 ? offset.current / SHEET_UP_RESISTANCE : offset.current), moved: false, samples: [{ t: event.timeStamp, y: event.clientY }] };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* synthetic pointers cannot be captured */
      }
    },
    onPointerMove(event) {
      const active = drag.current;
      if (!active || event.pointerId !== active.id) return;
      active.moved = true;
      active.samples.push({ t: event.timeStamp, y: event.clientY });
      if (active.samples.length > MAX_SAMPLES) active.samples.shift();
      draw(sheetOffset(event.clientY - active.startY));
    },
    onPointerUp: (event) => release(event, false),
    onPointerCancel: (event) => release(event, true),
  };
}
