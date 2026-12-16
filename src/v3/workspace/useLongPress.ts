'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { LONG_PRESS_MS, PRESS_IN_MS, PRESS_SCALE, withinLongPressSlop, type MotionApi } from '@/v3/motion';
import { haptic, type DragStart } from './reorderDrag';

/**
 * The hold that starts reordering (SPEC 14.5): 450 ms with the finger within 8 px. From 140 ms the
 * row presses in to 98.5% so the hold is felt, and a hold that is let go or wanders springs back.
 * Reduced motion drops the press-in (spatial motion is removed) but keeps the hold.
 */
export interface LongPressOptions {
  enabled: boolean;
  /** The row that presses in. */
  target: RefObject<HTMLElement | null>;
  motion: Pick<MotionApi, 'mode' | 'springTo'>;
  /** The hold completed: the finger, where it is now. */
  onFire(start: DragStart): void;
}

interface Hold {
  pointerId: number;
  pointerType: string;
  x0: number;
  y0: number;
  x: number;
  y: number;
}

export interface PressPoint {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
}

export function useLongPress({ enabled, target, motion, onFire }: LongPressOptions) {
  const hold = useRef<Hold | null>(null);
  const timers = useRef<{ press?: ReturnType<typeof setTimeout>; fire?: ReturnType<typeof setTimeout> }>({});
  const scale = useRef<{ stop(): void } | null>(null);
  const pressed = useRef(false);
  const latest = useRef({ enabled, motion, onFire });
  latest.current = { enabled, motion, onFire };

  const springScale = useCallback(
    (to: number) => {
      const el = target.current;
      if (!el) return;
      scale.current?.stop();
      const from = Number.parseFloat(el.style.scale) || 1;
      scale.current = latest.current.motion.springTo({
        from,
        to,
        name: 'spatialFast',
        restDelta: 0.002,
        restSpeed: 0.02,
        set: (value) => {
          el.style.scale = value === 1 ? '' : String(value);
        },
        done: () => {
          scale.current = null;
        },
      });
    },
    [target],
  );

  const cancel = useCallback(() => {
    clearTimeout(timers.current.press);
    clearTimeout(timers.current.fire);
    timers.current = {};
    hold.current = null;
    if (pressed.current) {
      pressed.current = false;
      springScale(1);
    }
  }, [springScale]);

  const down = useCallback(
    (point: PressPoint) => {
      cancel();
      if (!latest.current.enabled) return;
      hold.current = { pointerId: point.pointerId, pointerType: point.pointerType, x0: point.clientX, y0: point.clientY, x: point.clientX, y: point.clientY };
      timers.current.press = setTimeout(() => {
        if (latest.current.motion.mode === 'reduced') return;
        pressed.current = true;
        springScale(PRESS_SCALE);
      }, PRESS_IN_MS);
      timers.current.fire = setTimeout(() => {
        const h = hold.current;
        if (!h) return;
        clearTimeout(timers.current.press);
        timers.current = {};
        hold.current = null;
        // The drag takes the row's scale over from here.
        scale.current?.stop();
        scale.current = null;
        pressed.current = false;
        haptic(10, latest.current.motion.mode);
        latest.current.onFire({ pointerId: h.pointerId, pointerType: h.pointerType, clientX: h.x, clientY: h.y });
      }, LONG_PRESS_MS);
    },
    [cancel, springScale],
  );

  const move = useCallback(
    (point: PressPoint) => {
      const h = hold.current;
      if (!h || h.pointerId !== point.pointerId) return;
      h.x = point.clientX;
      h.y = point.clientY;
      if (!withinLongPressSlop(point.clientX - h.x0, point.clientY - h.y0)) cancel();
    },
    [cancel],
  );

  useEffect(() => cancel, [cancel]);
  // Turned off mid-hold (editing ended, reordering began elsewhere): the hold is dropped.
  useEffect(() => {
    if (!enabled) cancel();
  }, [enabled, cancel]);

  return { down, move, cancel };
}
