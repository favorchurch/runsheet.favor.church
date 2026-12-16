import type { MotionMode } from './mode';
import { isAtRest, REST_DELTA_PX, REST_SPEED_PX, stepSpring, type SpringState } from './spring';
import { REDUCED_FADE_MS, resolveToken, SPRING_TOKENS, type SpringTokenName, type TokenName } from './tokens';

/**
 * Element animation helpers (SPEC 14.2, 14.20 S2). Only transform-type properties (translate,
 * scale, rotate, transform), clip-path and opacity may be animated. No background, border or
 * text colour, and no layout property, ever. Anything else throws so a violation fails in tests.
 */
export const ANIMATABLE_PROPERTIES: ReadonlySet<string> = new Set(['opacity', 'translate', 'scale', 'rotate', 'transform', 'clipPath']);
/** Spatial properties: removed in reduced mode, where only opacity still fades. */
const SPATIAL_PROPERTIES: ReadonlySet<string> = new Set(['translate', 'scale', 'rotate', 'transform', 'clipPath']);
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

/** Reduced motion keeps only the opacity of each frame. null when no frame fades. */
function withoutSpatial(keyframes: MotionKeyframe[]): MotionKeyframe[] | null {
  const kept = keyframes.map((frame) => Object.fromEntries(Object.entries(frame).filter(([key]) => !SPATIAL_PROPERTIES.has(key)))) as MotionKeyframe[];
  return kept.some((frame) => frame.opacity !== undefined) ? kept : null;
}

/**
 * Play keyframes on a token. Spatial tokens do not run in reduced mode: the element is simply at
 * its end state. Effect tokens and exit fade for 100 ms linear, and any spatial property in their
 * keyframes (translate, scale, rotate, transform, clip-path) is dropped.
 */
export function animate(el: Animatable | null | undefined, keyframes: MotionKeyframe[], name: TokenName, options: AnimateOptions): MotionHandle {
  assertAnimatable(keyframes);
  const token = resolveToken(name, options.mode);
  if (!token) return NO_MOTION;
  const frames = options.mode === 'reduced' ? withoutSpatial(keyframes) : keyframes;
  if (!frames) return NO_MOTION;
  return run(el, frames, {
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
    duration: Math.max(1, reduced ? REDUCED_FADE_MS : ms),
    delay: reduced ? 0 : (options.delayMs ?? 0),
    easing: 'linear',
    fill: options.fill ?? 'backwards',
  });
}

const MAX_RUN_MS = 3000;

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
  /** Rest thresholds in the animated unit. Defaults are px: pass small ones for scale or opacity. */
  restDelta?: number;
  restSpeed?: number;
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
  const { to, mode, set, done, restDelta = REST_DELTA_PX, restSpeed = REST_SPEED_PX } = options;
  // An unusable start (NaN from a 0/0 measurement) snaps rather than looping forever.
  if (mode === 'reduced' || !Number.isFinite(options.from) || !Number.isFinite(to)) {
    set(to);
    done?.();
    return { stop() {} };
  }
  const { stiffness, damping: base } = SPRING_TOKENS[options.name ?? 'spatialFast'];
  const damping = mode === 'calm' ? 1 : base;
  const scheduler = options.scheduler ?? browserScheduler();
  let state: SpringState = { position: options.from, velocity: Number.isFinite(options.velocity) ? (options.velocity as number) : 0 };
  const startedAt = scheduler.now();
  let last = startedAt;
  let frame = 0;
  let stopped = false;

  const step = (time: number) => {
    if (stopped) return;
    const dt = Math.min(0.032, Math.max(0.001, (time - last) / 1000));
    last = time;
    state = stepSpring(state, to, stiffness, damping, dt);
    // Whatever the inputs, a release never runs longer than the slowest spring takes to settle.
    if (isAtRest(state, to, restDelta, restSpeed) || time - startedAt > MAX_RUN_MS) {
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
