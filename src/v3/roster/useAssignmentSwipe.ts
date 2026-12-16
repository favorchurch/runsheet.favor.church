'use client';

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { ACCEPT_WIDTH, DECLINE_WIDTH, OFFLINE_MAX_TRAVEL, assignmentArmed, assignmentOffset, assignmentRelease, lockDirection } from '@/v3/motion';
import { uiMotion } from '@/v3/ui/uiMotion';
import { HAPTIC, haptic } from './haptics';
import { TOUCH_BELOW, type SwipeHost, type SwipeRowHandle } from './swipeHost';

/**
 * One assignment row's swipe (SPEC 14.7). The row follows the finger exactly, the arm point and
 * the release come from the pure decisions in src/v3/motion/gestures.ts, and nothing re-renders
 * under the finger: travel is written straight to the element and React only hears when the row
 * arms, opens or closes.
 */

export type SwipeSide = 'accept' | 'decline';

/** Release speed is read over the last 90 ms of finger travel. */
const VELOCITY_WINDOW_MS = 90;

interface Sample {
  t: number;
  x: number;
}

/** Release velocity in px/s, positive to the right. */
export function releaseSpeed(samples: readonly Sample[]): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  const first = samples.find((sample) => last.t - sample.t <= VELOCITY_WINDOW_MS);
  if (!first || last.t <= first.t) return 0;
  const speed = ((last.x - first.x) / (last.t - first.t)) * 1000;
  return Number.isFinite(speed) ? speed : 0;
}

interface Drag {
  id: number;
  x0: number;
  y0: number;
  base: number;
  locked: boolean;
  samples: Sample[];
}

export interface AssignmentSwipeOptions {
  id: number;
  host: SwipeHost | null;
  /** The row can be swiped: it needs a response and none is in flight. */
  enabled: boolean;
  /** Responses need a connection: the row resists and nothing is sent. */
  offline: boolean;
  onAccept(): void;
  /** Opens the decline confirmation. A swipe never declines. */
  onDecline(): void;
}

export interface AssignmentSwipe {
  boxRef: RefObject<HTMLDivElement | null>;
  slideRef: RefObject<HTMLDivElement | null>;
  rowButtonRef: RefObject<HTMLButtonElement | null>;
  handlers: {
    onPointerDown(event: ReactPointerEvent<HTMLElement>): void;
    onPointerMove(event: ReactPointerEvent<HTMLElement>): void;
    onPointerUp(event: ReactPointerEvent<HTMLElement>): void;
    onPointerCancel(event: ReactPointerEvent<HTMLElement>): void;
  };
  /** Past the arm point: the track reads "Release to ...". */
  armed: SwipeSide | null;
  /** Settled open on one side: its action is a real button. */
  open: SwipeSide | null;
  /** Run the action of a revealed button: the row closes, then the action runs. */
  activate(side: SwipeSide): void;
}

const px = (value: number) => `${value}px`;

export function useAssignmentSwipe(options: AssignmentSwipeOptions): AssignmentSwipe {
  const boxRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const rowButtonRef = useRef<HTMLButtonElement>(null);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const x = useRef(0);
  const drag = useRef<Drag | null>(null);
  const spring = useRef<{ stop(): void } | null>(null);
  const armedRef = useRef<SwipeSide | null>(null);
  const holdFinger = useRef<(() => void) | null>(null);
  const holdOpen = useRef<(() => void) | null>(null);
  const peek = useRef<(() => void) | null>(null);
  const [armed, setArmedState] = useState<SwipeSide | null>(null);
  const [open, setOpen] = useState<SwipeSide | null>(null);
  const openRef = useRef<SwipeSide | null>(null);
  const handle = useRef<SwipeRowHandle | null>(null);

  const width = () => boxRef.current?.offsetWidth ?? 0;

  const draw = (value: number) => {
    const slide = slideRef.current;
    const box = boxRef.current;
    if (!slide?.isConnected || !box) return;
    x.current = value;
    slide.style.translate = value ? `${value}px 0` : '';
    box.style.setProperty('--asg-sw', px(Math.abs(value)));
    if (value > 0) box.dataset.dir = 'accept';
    else if (value < 0) box.dataset.dir = 'decline';
    else delete box.dataset.dir;
  };

  const setArmed = (next: SwipeSide | null, withFeedback: boolean) => {
    if (armedRef.current === next) return;
    armedRef.current = next;
    setArmedState(next);
    if (!withFeedback) return;
    haptic(next ? HAPTIC.arm : HAPTIC.disarm);
    if (next) {
      const icon = boxRef.current?.querySelector(next === 'accept' ? '.v3-asg-trk-l svg' : '.v3-asg-trk-r svg');
      uiMotion.animate(icon as Element | null, [{ scale: 0.7 }, { scale: 1 }], 'spatialFast');
    }
  };

  const setOpenSide = (side: SwipeSide | null) => {
    openRef.current = side;
    setOpen(side);
  };

  const hold = (slot: typeof holdFinger, reason: 'finger' | 'open-row') => {
    const gate = latest.current.host?.gate;
    if (gate && !slot.current) slot.current = gate.hold(reason);
  };
  const drop = (slot: typeof holdFinger) => {
    const release = slot.current;
    slot.current = null;
    release?.();
  };

  const stopSpring = () => {
    spring.current?.stop();
    spring.current = null;
    peek.current?.();
    peek.current = null;
  };

  /** Close: a closing row stops at rest. It never overshoots and never shows the other side's action. */
  const closeRow = (velocity = 0) => {
    const side = Math.sign(x.current);
    stopSpring();
    setOpenSide(null);
    setArmed(null, false);
    const host = latest.current.host;
    if (host?.openRow === handle.current) host.setOpen(null);
    // Updates that arrive while the row travels back wait for it (SPEC 14.2).
    hold(holdOpen, 'open-row');
    spring.current = uiMotion.springTo({
      from: x.current,
      to: 0,
      velocity,
      set: (value) => draw(side > 0 ? Math.max(0, value) : side < 0 ? Math.min(0, value) : 0),
      done: () => {
        spring.current = null;
        draw(0);
        drop(holdOpen);
      },
    });
  };

  const openRowTo = (side: SwipeSide, velocity: number) => {
    stopSpring();
    const host = latest.current.host;
    setOpenSide(side);
    hold(holdOpen, 'open-row');
    if (host && handle.current) host.setOpen(handle.current);
    spring.current = uiMotion.springTo({
      from: x.current,
      to: side === 'accept' ? ACCEPT_WIDTH : -DECLINE_WIDTH,
      velocity,
      set: draw,
      done: () => {
        spring.current = null;
      },
    });
  };

  const finish = (cancel: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.locked) return;
    const o = latest.current;
    slideRef.current?.removeAttribute('data-swiping');
    o.host?.suppressClick(boxRef.current);
    const velocity = releaseSpeed(d.samples);
    const decision = cancel ? 'close' : assignmentRelease(x.current, velocity, width(), o.offline);
    switch (decision) {
      case 'accept':
        haptic(HAPTIC.commit);
        // The row springs back over the green track. The request goes now, the row shows Sending once it is home.
        closeRow(Math.min(velocity, 0));
        o.onAccept();
        break;
      case 'decline-confirm':
        haptic(HAPTIC.decline);
        closeRow(velocity);
        o.onDecline();
        break;
      case 'open-accept':
        openRowTo('accept', velocity);
        break;
      case 'open-decline':
        openRowTo('decline', velocity);
        break;
      default:
        closeRow(velocity);
    }
    drop(holdFinger);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    const o = latest.current;
    if (!o.enabled || event.button !== 0 || drag.current) return;
    if (o.host?.consume(event.nativeEvent)) return;
    // A mouse only swipes in a narrow window (a stand-in for a finger); at 900 and up nothing depends on it.
    if (event.pointerType === 'mouse' && window.innerWidth >= TOUCH_BELOW) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select')) return;
    drag.current = {
      id: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      base: x.current,
      locked: false,
      samples: [{ t: event.timeStamp, x: event.clientX }],
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || event.pointerId !== d.id) return;
    const o = latest.current;
    d.samples.push({ t: event.timeStamp, x: event.clientX });
    while (d.samples.length > 2 && event.timeStamp - d.samples[0].t > VELOCITY_WINDOW_MS) d.samples.shift();
    const dx = event.clientX - d.x0;
    const dy = event.clientY - d.y0;
    if (!d.locked) {
      const lock = lockDirection(dx, dy);
      if (lock === 'scroll') {
        drag.current = null;
        return;
      }
      if (lock === 'pending') return;
      d.locked = true;
      // The row picks up under the finger where the lock happened, so it does not jump.
      d.base = x.current - dx;
      stopSpring();
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* a pointer that has already gone: the release below still ends the gesture */
      }
      hold(holdFinger, 'finger');
      slideRef.current?.setAttribute('data-swiping', '');
    }
    const next = assignmentOffset(d.base + dx, width(), o.offline);
    draw(next);
    setArmed(o.offline ? null : assignmentArmed(next, width()), true);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (drag.current && event.pointerId === drag.current.id) finish(false);
  };
  const onPointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    if (drag.current && event.pointerId === drag.current.id) finish(true);
  };

  const activate = (side: SwipeSide) => {
    const o = latest.current;
    if (side === 'accept') haptic(HAPTIC.commit);
    closeRow(0);
    rowButtonRef.current?.focus({ preventScroll: true });
    if (side === 'accept') o.onAccept();
    else o.onDecline();
  };

  // The row's handle for the host: closing, and the first-use hint's peek.
  useLayoutEffect(() => {
    const host = options.host;
    const element = boxRef.current;
    if (!host || !element) return;
    const row: SwipeRowHandle = {
      id: options.id,
      element,
      canPeek: () => latest.current.enabled && !latest.current.offline,
      busy: () => drag.current !== null || openRef.current !== null || spring.current !== null,
      close: () => closeRow(0),
      peekTo(to, done) {
        stopSpring();
        let live = true;
        peek.current = () => {
          live = false;
        };
        spring.current = uiMotion.springTo({
          from: x.current,
          to,
          name: 'spatial',
          set: (value) => {
            // Coming home the row stops at rest instead of showing the other side.
            if (!live) return;
            draw(to === 0 ? (x.current > 0 ? Math.max(0, value) : Math.min(0, value)) : value);
          },
          done: () => {
            spring.current = null;
            if (live) done();
          },
        });
      },
      endPeek() {
        if (x.current !== 0 && openRef.current === null && drag.current === null) closeRow(0);
        else stopSpring();
      },
    };
    handle.current = row;
    const unregister = host.register(row);
    return () => {
      unregister();
      handle.current = null;
    };
    // The row's identity is its host and id; everything else is read from latest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.host, options.id]);

  // A row that stops being swipeable (a response is sending, it was confirmed) goes home at once.
  useEffect(() => {
    if (options.enabled) return;
    drag.current = null;
    stopSpring();
    drop(holdFinger);
    drop(holdOpen);
    setOpenSide(null);
    setArmed(null, false);
    draw(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.enabled]);

  // Fixtures draw a row part way with no finger on it.
  const pose = options.host?.poses[options.id];
  useLayoutEffect(() => {
    if (pose === undefined) return;
    // A still is the rendered offset itself, so offline it stops at the same 28 px a finger reaches.
    const offline = latest.current.offline;
    const clamped = offline ? Math.max(-OFFLINE_MAX_TRAVEL, Math.min(OFFLINE_MAX_TRAVEL, pose)) : assignmentOffset(pose, width(), false);
    draw(clamped);
    setArmed(offline ? null : assignmentArmed(clamped, width()), false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pose]);

  useEffect(
    () => () => {
      drag.current = null;
      stopSpring();
      drop(holdFinger);
      drop(holdOpen);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return {
    boxRef,
    slideRef,
    rowButtonRef,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
    armed,
    open,
    activate,
  };
}
