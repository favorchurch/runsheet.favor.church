/**
 * Spring reference simulation (SPEC 14.2). Durations are derived from stiffness and damping ratio
 * at mass 1, never chosen. The step size and rest rule below are the ones the stamped prototype
 * used to produce the SPEC table, so the derived times reproduce it.
 */
export interface SpringProfile {
  /** Time to first reach 90% of the distance, in ms. */
  t90Ms: number;
  /** Time until the spring has come to rest, in ms. This is the animation duration. */
  settleMs: number;
  /** Peak overshoot beyond the target as a fraction of the distance (0.082 is 8.2%). */
  overshoot: number;
  /** Position samples from 0 to 1, resampled for a CSS linear() easing. Ends exactly on 1. */
  samples: number[];
}

const DT = 1 / 240;
const MAX_SECONDS = 3;
/** Rest = within this of the target and slower than REST_VELOCITY, held for REST_HOLD steps. */
const REST_POSITION = 0.0015;
const REST_VELOCITY = 0.02;
const REST_HOLD = 12;
const MIN_SAMPLES = 12;
const MAX_SAMPLES = 48;

const cache = new Map<string, SpringProfile>();

export function simulateSpring(stiffness: number, damping: number): SpringProfile {
  const key = `${stiffness}:${damping}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const c = 2 * damping * Math.sqrt(stiffness);
  let x = 0;
  let v = 0;
  let t = 0;
  let calm = 0;
  let t90: number | null = null;
  let peak = 0;
  const points = [0];
  while (t < MAX_SECONDS) {
    v += (stiffness * (1 - x) - c * v) * DT;
    x += v * DT;
    t += DT;
    points.push(x);
    if (t90 === null && x >= 0.9) t90 = t;
    peak = Math.max(peak, x - 1);
    if (Math.abs(1 - x) < REST_POSITION && Math.abs(v) < REST_VELOCITY) {
      if (++calm > REST_HOLD) break;
    } else calm = 0;
  }

  const count = Math.min(MAX_SAMPLES, Math.max(MIN_SAMPLES, Math.round(t * 60)));
  const samples: number[] = [];
  for (let i = 0; i <= count; i++) {
    const point = points[Math.min(points.length - 1, Math.round((i / count) * (points.length - 1)))];
    samples.push(i === count ? 1 : Number(point.toFixed(4)));
  }
  const profile: SpringProfile = {
    t90Ms: Math.round((t90 ?? t) * 1000),
    settleMs: Math.round(t * 1000),
    overshoot: peak,
    samples,
  };
  cache.set(key, profile);
  return profile;
}

/** A CSS linear() easing through the simulated positions. */
export function linearEasing(samples: readonly number[]): string {
  return `linear(${samples.join(',')})`;
}

export interface SpringState {
  position: number;
  velocity: number;
}

/** Advance a live spring by dt seconds toward target (four substeps for stability). */
export function stepSpring(state: SpringState, target: number, stiffness: number, damping: number, dt: number): SpringState {
  const c = 2 * damping * Math.sqrt(stiffness);
  let { position, velocity } = state;
  for (let i = 0; i < 4; i++) {
    velocity += ((stiffness * (target - position) - c * velocity) * dt) / 4;
    position += (velocity * dt) / 4;
  }
  return { position, velocity };
}

/** Default rest thresholds for a live spring in px: within 0.4 px of the target and slower than 8 px/s. */
export const REST_DELTA_PX = 0.4;
export const REST_SPEED_PX = 8;

/** A live spring has settled when it is within restDelta of the target and slower than restSpeed (per second). */
export function isAtRest(state: SpringState, target: number, restDelta = REST_DELTA_PX, restSpeed = REST_SPEED_PX): boolean {
  return Math.abs(target - state.position) < restDelta && Math.abs(state.velocity) < restSpeed;
}
