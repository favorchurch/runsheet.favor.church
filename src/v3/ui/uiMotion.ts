import {
  NO_MOTION,
  animate as animateToken,
  fade as fadeElement,
  resolveMotionMode,
  springTo as springToPosition,
  type Animatable,
  type MotionApi,
  type MotionHandle,
  type MotionMode,
} from '@/v3/motion';

/**
 * Overlay motion (SPEC 14.3 C8 to C11). Only translate, scale and opacity animate, so a surface
 * never recolours (SPEC 14.20 S2). Every duration and curve comes from a motion token.
 */

/** The part of the motion API the overlays use. */
export type UiMotion = Pick<MotionApi, 'mode' | 'animate' | 'fade' | 'springTo'>;

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
const WIDE_FROM = 600;
const WIDE_QUERY = `(min-width: ${WIDE_FROM}px)`;

function systemReduced(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_QUERY).matches;
}

/**
 * The mode a surface plays in, read when it animates. MotionProvider marks the document element
 * with the mode (system setting, account preference, running service) so overlays that open outside
 * its wrapper follow it. With no provider mounted the system setting decides.
 */
function currentMode(): MotionMode {
  const marked = typeof document === 'undefined' ? undefined : document.documentElement.dataset.motion;
  if (marked === 'expressive' || marked === 'calm' || marked === 'reduced') return marked;
  return resolveMotionMode({ systemReduced: systemReduced(), serviceRunning: false });
}

export const uiMotion: UiMotion = {
  get mode() {
    return currentMode();
  },
  animate: (el, keyframes, name, options) => animateToken(el, keyframes, name, { mode: currentMode(), ...options }),
  fade: (el, from, to, ms, options) => fadeElement(el, from, to, ms, { mode: currentMode(), ...options }),
  springTo: (options) => springToPosition({ ...options, mode: currentMode() }),
};

/** Bottom sheet under 600, centered dialog from 600, right drawer or full screen for size "full". */
export type OverlayKind = 'sheet' | 'dialog' | 'drawer' | 'fullscreen';

export function isWideViewport(): boolean {
  if (typeof window === 'undefined') return true;
  return typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY).matches : window.innerWidth >= WIDE_FROM;
}

export function overlayKind(size: 'sheet' | 'wide' | 'full', wide: boolean): OverlayKind {
  if (size === 'full') return wide ? 'drawer' : 'fullscreen';
  return wide ? 'dialog' : 'sheet';
}

const px = (value: number) => `${value}px`;

/** C9: a dialog scales from 92% in and leaves to 96%. */
export const DIALOG_SCALE_IN = 0.92;
export const DIALOG_SCALE_OUT = 0.96;
/** C10: a popover scales from 94% and fades once over 90 ms. */
export const POPOVER_SCALE = 0.94;
export const POPOVER_FADE_MS = 90;
/** C11: a toast rises 20 px from 96% and leaves down 12 px. */
export const TOAST_RISE = 20;
export const TOAST_FALL = 12;
export const TOAST_SCALE_IN = 0.96;
/** C8: a sheet or drawer leaves a little past its own size so no edge shows on the exit curve. */
const SLIDE_OUT = '105%';
const BOTH = { fill: 'both' } as const;

const OPAQUE = [{ opacity: 0 }, { opacity: 1 }];
const GONE = [{ opacity: 1 }, { opacity: 0 }];

/** One handle for several animations: finished when all are, cancelled together. */
export function group(handles: MotionHandle[]): MotionHandle {
  if (handles.every((handle) => handle === NO_MOTION)) return NO_MOTION;
  return {
    finished: Promise.all(handles.map((handle) => handle.finished)).then(() => undefined),
    cancel: () => handles.forEach((handle) => handle.cancel()),
  };
}

export function enterScrim(motion: UiMotion, scrim: Animatable | null | undefined): MotionHandle {
  return motion.animate(scrim, OPAQUE, 'effects');
}

/** The scrim fades out on its own clock: the effects token outlasts the sheet's exit curve. */
export function exitScrim(motion: UiMotion, scrim: Animatable | null | undefined): MotionHandle {
  return motion.animate(scrim, GONE, 'effects', BOTH);
}

/**
 * A panel coming in. Reduced motion turns the travel into a fade: the spatial tokens do not run
 * there, so the fade is added next to them.
 */
export function enterPanel(motion: UiMotion, kind: OverlayKind, panel: Animatable | null | undefined): MotionHandle {
  const reduced = motion.mode === 'reduced';
  switch (kind) {
    case 'sheet':
      return group([
        motion.animate(panel, [{ translate: '0 100%' }, { translate: '0 0' }], 'spatial'),
        reduced ? motion.animate(panel, OPAQUE, 'effects') : NO_MOTION,
      ]);
    case 'drawer':
      return group([
        motion.animate(panel, [{ translate: '100% 0' }, { translate: '0 0' }], 'spatial'),
        reduced ? motion.animate(panel, OPAQUE, 'effects') : NO_MOTION,
      ]);
    case 'dialog':
      return group([
        motion.animate(panel, [{ scale: DIALOG_SCALE_IN }, { scale: 1 }], 'spatialFast'),
        motion.animate(panel, OPAQUE, 'effectsFast'),
      ]);
    default:
      return motion.animate(panel, OPAQUE, 'effects');
  }
}

/** A panel leaving. The returned handle is the one whose end means it is gone. */
export function exitPanel(motion: UiMotion, kind: OverlayKind, panel: Animatable | null | undefined): MotionHandle {
  const reduced = motion.mode === 'reduced';
  switch (kind) {
    case 'sheet':
      return reduced
        ? motion.animate(panel, GONE, 'effects', BOTH)
        : motion.animate(panel, [{ translate: '0 0' }, { translate: `0 ${SLIDE_OUT}` }], 'exit', BOTH);
    case 'drawer':
      return reduced
        ? motion.animate(panel, GONE, 'effects', BOTH)
        : motion.animate(panel, [{ translate: '0 0' }, { translate: `${SLIDE_OUT} 0` }], 'exit', BOTH);
    case 'dialog':
      motion.animate(panel, [{ scale: 1 }, { scale: DIALOG_SCALE_OUT }], 'spatialFast', BOTH);
      return motion.animate(panel, GONE, 'effectsFast', BOTH);
    default:
      return motion.animate(panel, GONE, 'effects', BOTH);
  }
}

/** Where a popover grows from: the corner nearest its button. */
export const POPOVER_ORIGIN = { end: 'top right', start: 'top left', up: 'bottom center' } as const;

export function enterPopover(motion: UiMotion, pop: Animatable | null | undefined): MotionHandle {
  return group([
    motion.animate(pop, [{ scale: POPOVER_SCALE }, { scale: 1 }], 'spatialFast'),
    motion.fade(pop, 0, 1, POPOVER_FADE_MS),
  ]);
}

export function exitPopover(motion: UiMotion, pop: Animatable | null | undefined): MotionHandle {
  motion.animate(pop, [{ scale: 1 }, { scale: POPOVER_SCALE }], 'spatialFast', BOTH);
  return motion.animate(pop, GONE, 'effectsFast', BOTH);
}

export function enterToast(motion: UiMotion, toast: Animatable | null | undefined): MotionHandle {
  return group([
    motion.animate(
      toast,
      [
        { translate: `0 ${px(TOAST_RISE)}`, scale: TOAST_SCALE_IN },
        { translate: '0 0', scale: 1 },
      ],
      'spatialFast',
    ),
    motion.animate(toast, OPAQUE, 'effectsFast'),
  ]);
}

export function exitToast(motion: UiMotion, toast: Animatable | null | undefined): MotionHandle {
  motion.animate(toast, [{ translate: '0 0' }, { translate: `0 ${px(TOAST_FALL)}` }], 'spatialFast', BOTH);
  return motion.animate(toast, GONE, 'effectsFast', BOTH);
}

/**
 * Leave a surface that React has already removed: a copy stays where it was, cannot be reached,
 * plays `play`, and is dropped when that ends. Nothing is left behind when no motion runs.
 */
export function ghostOut(el: HTMLElement, host: Element | null | undefined, play: (ghost: HTMLElement) => MotionHandle): void {
  if (!host?.isConnected) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.setAttribute('inert', '');
  ghost.setAttribute('aria-hidden', 'true');
  for (const attribute of ['id', 'role', 'aria-live', 'tabindex']) ghost.removeAttribute(attribute);
  ghost.querySelectorAll('[id], [tabindex]').forEach((node) => {
    node.removeAttribute('id');
    node.removeAttribute('tabindex');
  });
  // A copy of a frame would load its page again. Its box and its ground stay.
  ghost.querySelectorAll('iframe').forEach((frame) => {
    frame.removeAttribute('src');
    frame.removeAttribute('srcdoc');
  });
  ghost.style.pointerEvents = 'none';
  host.appendChild(ghost);
  const handle = play(ghost);
  if (handle === NO_MOTION) {
    ghost.remove();
    return;
  }
  void handle.finished.then(() => ghost.remove());
}
