import type { MotionMode } from './mode';
import { isAtRest, stepSpring, type SpringState } from './spring';
import { REDUCED_FADE_MS, resolveToken, SPRING_TOKENS, type SpringTokenName, type TokenName } from './tokens';

/**
 * Element animation helpers (SPEC 14.2, 14.20 S2). Only transform-type properties (translate,
 * scale, rotate, transform), clip-path and opacity may be animated. No background, border or
 * text colour, and no layout property, ever. Anything else throws so a violation fails in tests.
 */
export const ANIMATABLE_PROPERTIES: ReadonlySet<string> = new Set(['opacity', 'translate', 'scale', 'rotate', 'transform', 'clipPath']);
/** Keyframe keys that are not CSS properties. */
const KEYFRAME_CONTROL_KEYS: ReadonlySet<string> = new Set(['offset', 'easing', 'composite']);

export interface MotionKeyframe {
  opacity?: number | string;
  translate?: string;
  scale?: number | string;
  rotate?: string;
  transform?: string;
  clipPath?: string;
  offset?: number;
  easing?: string;
}

export function assertAnimatable(keyframes: readonly object[]): void {
  for (const frame of keyframes) {
    for (const key of Object.keys(frame)) {
      if (!ANIMATABLE_PROPERTIES.has(key) && !KEYFRAME_CONTROL_KEYS.has(key)) {
        throw new Error(`Motion may only animate transform, translate, scale, rotate, clip-path and opacity, not "${key}"`);
      }
    }
  }
}

export interface MotionHandle {
  finished: Promise<void>;
  cancel(): void;
}

/** What an animation that did not run returns: finished already, nothing to cancel. */
export const NO_MOTION: MotionHandle = { finished: Promise.resolve(), cancel() {} };

/** The part of an element this module needs, so tests can pass a plain object. */
export interface Animatable {
  animate?(keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation;
}

export interface AnimateOptions {
  mode: MotionMode;
  /** Delay in ms (dropped in reduced mode). */
  delayMs?: number;
  /** Defaults to 'backwards': hold the first frame during a delay, then rest on the CSS value. */
  fill?: FillMode;
}

function run(el: Animatable | null | undefined, keyframes: MotionKeyframe[], options: KeyframeAnimationOptions): MotionHandle {
  if (!el || typeof el.animate !== 'function') return NO_MOTION;
  try {
    const animation = el.animate(keyframes as Keyframe[], options);
    const finished = animation.finished.then(
      () => undefined,
      () => undefined,
    );
    return { finished, cancel: () => animation.cancel() };
  } catch {
    return NO_MOTION;
  }
}

/**
 * Play keyframes on a token. Spatial tokens do not run in reduced mode: the element is simply at
 * its end state. Effect tokens fade for 100 ms linear.
 */
export function animate(el: Animatable | null | undefined, keyframes: MotionKeyframe[], name: TokenName, options: AnimateOptions): MotionHandle {
  assertAnimatable(keyframes);
  const token = resolveToken(name, options.mode);
  if (!token) return NO_MOTION;
  return run(el, keyframes, {
    duration: Math.max(1, token.durationMs),
    easing: token.easing,
    delay: options.mode === 'reduced' ? 0 : (options.delayMs ?? 0),
    fill: options.fill ?? 'backwards',
  });
}

/** An opacity fade with an explicit length (fade-through: old body out in 90 ms, new in from 70 ms). */
export function fade(el: Animatable | null | undefined, from: number, to: number, ms: number, options: AnimateOptions): MotionHandle {
  const reduced = options.mode === 'reduced';
  return run(el, [{ opacity: from }, { opacity: to }], {
    duration: Math.max(1, reduced ? Math.min(ms, REDUCED_FADE_MS) : ms),
    delay: reduced ? 0 : (options.delayMs ?? 0),
    easing: 'linear',
    fill: options.fill ?? 'backwards',
  });
}

export interface Scheduler {
  now(): number;
  request(callback: (time: number) => void): number;
  cancel(id: number): void;
}

const browserScheduler = (): Scheduler => ({
  now: () => performance.now(),
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
});

export interface SpringToOptions {
  from: number;
  to: number;
  /** Release velocity in the same units per second, so the finger's speed carries into the settle. */
  velocity?: number;
  /** Defaults to spatialFast. */
  name?: SpringTokenName;
  mode: MotionMode;
  /** Receives each position. The caller writes it to a transform. */
  set(position: number): void;
  done?(): void;
  scheduler?: Scheduler;
}

/**
 * A live spring for gesture releases. Reduced mode releases snap straight to the end state.
 * Calm mode runs it at damping ratio 1.
 */
export function springTo(options: SpringToOptions): { stop(): void } {
  const { to, mode, set, done } = options;
  if (mode === 'reduced') {
    set(to);
    done?.();
    return { stop() {} };
  }
  const { stiffness, damping: base } = SPRING_TOKENS[options.name ?? 'spatialFast'];
  const damping = mode === 'calm' ? 1 : base;
  const scheduler = options.scheduler ?? browserScheduler();
  let state: SpringState = { position: options.from, velocity: options.velocity ?? 0 };
  let last = scheduler.now();
  let frame = 0;
  let stopped = false;

  const step = (time: number) => {
    if (stopped) return;
    const dt = Math.min(0.032, Math.max(0.001, (time - last) / 1000));
    last = time;
    state = stepSpring(state, to, stiffness, damping, dt);
    if (isAtRest(state, to)) {
      set(to);
      done?.();
      return;
    }
    set(state.position);
    frame = scheduler.request(step);
  };
  frame = scheduler.request(step);
  return {
    stop() {
      stopped = true;
      scheduler.cancel(frame);
    },
  };
}
