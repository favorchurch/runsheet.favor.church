'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { NO_MOTION, useMotion, type MotionHandle } from '@/v3/motion';
import { rowFlipKey } from '@/v3/workspace/useRowMotion';
import {
  COLLAPSE_FADE_MS,
  FULL_INSET,
  GROW_FADE_MS,
  PANEL_EXIT_TRANSLATE,
  RISE_PX,
  insetCss,
  insetFor,
  layoutFor,
  poseFrame,
  rowOnScreen,
  type EditorLayout,
  type MorphPose,
} from './morph';

/** A leave that never reports finished (a hidden tab, a cancelled animation) still closes. */
const LEAVE_CAP_MS = 800;

/** What an element shows right now (mid-animation included), or `rest` when the property is unset. */
function shownNow(el: HTMLElement, prop: 'clipPath' | 'translate', rest: string): string {
  const value = window.getComputedStyle(el)[prop];
  return value && value !== 'none' ? value : rest;
}

function opacityNow(el: HTMLElement | null): number {
  const value = el ? Number.parseFloat(window.getComputedStyle(el).opacity) : Number.NaN;
  return Number.isFinite(value) ? value : 1;
}

/** The timeline row an activity is drawn as, inside the workspace the editor belongs to. */
function rowOf(from: HTMLElement, activityId: number): HTMLElement | null {
  const scope: ParentNode = from.closest('.v3-ws') ?? document;
  return scope.querySelector<HTMLElement>(`[data-flip="${rowFlipKey(activityId)}"]`);
}

export interface EditorMorph {
  /**
   * Plays the way out, then calls `finish`. With nothing to animate (a desktop column, no animation
   * support) `finish` runs at once. A second call while leaving does nothing.
   */
  leave(finish: () => void): void;
}

/**
 * The activity editor as the same object as its row (SPEC 14.6, 14.2).
 * - Under 600 the editor is clipped to the row's rectangle with a 12 px radius and the clip grows to
 *   the full screen on the spatial spring while the content fades in over 70 ms. It collapses back
 *   into the row's place and fades out over 110 ms. No separate title flies.
 * - 600 to 1179 the panel slides in from the right with the scrim fading in, and leaves on the exit curve.
 * - 1180 and up the editor takes the context column's place with a 12 px rise and fade, and the
 *   context column fades back in when the editor closes.
 * - Reduced motion: fades only. Only transform, clip-path and opacity animate, never a colour.
 * While the editor is open on 600 and up the row is held (data-held), see editor.css.
 */
export function useEditorMorph({
  sectionRef,
  scrimRef,
  activityId,
  pose,
}: {
  sectionRef: RefObject<HTMLElement | null>;
  scrimRef: RefObject<HTMLElement | null>;
  activityId: number;
  pose?: MorphPose;
}): EditorMorph {
  const motion = useMotion();
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const idRef = useRef(activityId);
  idRef.current = activityId;
  const poseRef = useRef(pose);
  const running = useRef<MotionHandle[]>([]);
  const mounted = useRef(false);
  const leaving = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    mounted.current = true;
    const m = motionRef.current;
    const layout: EditorLayout = layoutFor(window.innerWidth);
    const row = rowOf(section, idRef.current);
    const rowRect = row?.getBoundingClientRect();
    const box = section.getBoundingClientRect();
    const rowInset = rowRect && rowOnScreen(rowRect, window.innerHeight) ? insetFor(box, rowRect) : null;
    const scrim = scrimRef.current;
    const play = (handle: MotionHandle) => running.current.push(handle);

    const posed = poseRef.current;
    if (posed) {
      const frame = poseFrame(layout, posed, rowInset);
      if (frame.clipPath) section.style.clipPath = frame.clipPath;
      if (frame.translate) section.style.translate = frame.translate;
      section.style.opacity = String(frame.opacity);
      if (scrim && frame.scrimOpacity !== undefined) scrim.style.opacity = String(frame.scrimOpacity);
    } else if (layout === 'phone') {
      if (rowInset) {
        play(m.animate(section, [{ clipPath: insetCss(rowInset) }, { clipPath: insetCss(FULL_INSET) }], 'spatial'));
        play(m.fade(section, 0, 1, GROW_FADE_MS));
      } else {
        play(m.animate(section, [{ opacity: 0 }, { opacity: 1 }], 'effects'));
      }
    } else if (layout === 'panel') {
      play(m.animate(section, [{ translate: '100% 0' }, { translate: '0 0' }], 'spatial'));
      // Spatial motion is removed in reduced mode, so the panel fades instead.
      if (m.mode === 'reduced') play(m.animate(section, [{ opacity: 0 }, { opacity: 1 }], 'effects'));
      play(m.animate(scrim, [{ opacity: 0 }, { opacity: 1 }], 'effects'));
    } else {
      play(m.animate(section, [{ translate: `0 ${RISE_PX}px` }, { translate: '0 0' }], 'spatialFast'));
      play(m.animate(section, [{ opacity: 0 }, { opacity: 1 }], 'effects'));
    }

    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
      for (const handle of running.current) handle.cancel();
      running.current = [];
      if (posed) {
        section.style.clipPath = '';
        section.style.translate = '';
        section.style.opacity = '';
        if (scrim) scrim.style.opacity = '';
      }
    };
    // Plays once, when the editor mounts. Switching activity inside an open editor does not re-morph.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The editor took the context column's place: when it goes, the column fades back in. This runs after
  // the commit (the workspace reuses the same <aside>, so the column only exists again by then).
  useEffect(() => {
    const section = sectionRef.current;
    const scope: ParentNode = section?.closest('.v3-ws') ?? document;
    const posed = poseRef.current;
    return () => {
      if (posed || layoutFor(window.innerWidth) !== 'column') return;
      const context = scope.querySelector<HTMLElement>('.v3-ws-side');
      if (context) motionRef.current.animate(context, [{ opacity: 0 }, { opacity: 1 }], 'effects');
    };
  }, [sectionRef]);

  // The row being edited stays held beside a panel or column (a CSS state, not an animated colour). Checked
  // on every commit: the workspace can rebuild the row (it moves into the Earlier band, or the band is
  // hidden and shown) while the editor stays open.
  useEffect(() => {
    const section = sectionRef.current;
    const row = section ? rowOf(section, activityId) : null;
    if (row === held.current) return;
    held.current?.removeAttribute('data-held');
    row?.setAttribute('data-held', 'true');
    held.current = row;
  });
  useEffect(
    () => () => {
      held.current?.removeAttribute('data-held');
      held.current = null;
    },
    [],
  );

  const leave = useCallback(
    (finish: () => void) => {
      const section = sectionRef.current;
      if (leaving.current) return;
      leaving.current = true;
      if (!section) return finish();
      const m = motionRef.current;
      const layout = layoutFor(window.innerWidth);
      const handles: MotionHandle[] = [];
      const play = (handle: MotionHandle) => handles.push(handle);
      const hold = { fill: 'forwards' } as const;
      // Leaving from a tap during the way in starts where the editor is, not from fully open.
      const scrim = scrimRef.current;
      const from = {
        clip: shownNow(section, 'clipPath', insetCss(FULL_INSET)),
        translate: shownNow(section, 'translate', '0 0'),
        opacity: opacityNow(section),
        scrimOpacity: opacityNow(scrim),
      };
      for (const handle of running.current) handle.cancel();
      running.current = [];
      if (layout === 'phone') {
        const rowRect = rowOf(section, idRef.current)?.getBoundingClientRect();
        if (rowRect && rowOnScreen(rowRect, window.innerHeight)) {
          const inset = insetFor(section.getBoundingClientRect(), rowRect);
          play(m.animate(section, [{ clipPath: from.clip }, { clipPath: insetCss(inset) }], 'exit', hold));
          play(m.fade(section, from.opacity, 0, COLLAPSE_FADE_MS, hold));
        } else {
          play(m.animate(section, [{ opacity: from.opacity }, { opacity: 0 }], 'effects', hold));
        }
      } else if (layout === 'panel') {
        play(m.animate(section, [{ translate: from.translate }, { translate: PANEL_EXIT_TRANSLATE }], 'exit', hold));
        if (m.mode === 'reduced') play(m.animate(section, [{ opacity: from.opacity }, { opacity: 0 }], 'effects', hold));
        play(m.animate(scrim, [{ opacity: from.scrimOpacity }, { opacity: 0 }], 'effectsFast', hold));
      }
      if (handles.every((handle) => handle === NO_MOTION)) return finish();

      // Nothing in the editor takes a tap or a key while it goes.
      section.setAttribute('inert', '');
      running.current.push(...handles);
      let finished = false;
      const end = () => {
        if (finished || !mounted.current) return;
        finished = true;
        window.clearTimeout(timer.current);
        finish();
      };
      timer.current = window.setTimeout(end, LEAVE_CAP_MS);
      void Promise.all(handles.map((handle) => handle.finished)).then(end);
    },
    [sectionRef, scrimRef],
  );

  return { leave };
}
