import type { MotionMode } from './mode';
import { linearEasing, simulateSpring, type SpringProfile } from './spring';

/**
 * Motion tokens (SPEC 14.2 table). Stiffness and damping ratio at mass 1. Spatial springs move and
 * resize things and may overshoot. Effect springs change opacity and never overshoot.
 */
export const SPRING_TOKENS = {
  spatialFast: { stiffness: 800, damping: 0.6, kind: 'spatial' },
  spatial: { stiffness: 380, damping: 0.72, kind: 'spatial' },
  spatialSlow: { stiffness: 200, damping: 0.75, kind: 'spatial' },
  effectsFast: { stiffness: 3800, damping: 1, kind: 'effects' },
  effects: { stiffness: 1600, damping: 1, kind: 'effects' },
  effectsSlow: { stiffness: 800, damping: 1, kind: 'effects' },
} as const;

export type SpringTokenName = keyof typeof SPRING_TOKENS;
export type TokenName = SpringTokenName | 'exit';

export const SPRING_TOKEN_NAMES = Object.keys(SPRING_TOKENS) as SpringTokenName[];
export const TOKEN_NAMES: TokenName[] = [...SPRING_TOKEN_NAMES, 'exit'];

/** Sheets and side panels leaving: faster than entrances, never overshoots. */
export const EXIT_TOKEN = { easing: 'cubic-bezier(.3, 0, .8, .15)', durationMs: 200 } as const;

/** Reduced motion: effect fades are this long, linear. */
export const REDUCED_FADE_MS = 100;
/** Calm mode: spatial springs use this damping ratio (no overshoot). */
export const CALM_DAMPING = 1;

export interface ResolvedToken {
  easing: string;
  durationMs: number;
  /** Spring parameters actually used (calm raises damping). Absent for exit and reduced fades. */
  spring?: { stiffness: number; damping: number };
  profile?: SpringProfile;
}

/** The token as it plays in a mode. null means no motion: the element is simply at its end state. */
export function resolveToken(name: TokenName, mode: MotionMode): ResolvedToken | null {
  if (name === 'exit') {
    return mode === 'reduced' ? { easing: 'linear', durationMs: REDUCED_FADE_MS } : { ...EXIT_TOKEN };
  }
  const { stiffness, damping: base, kind } = SPRING_TOKENS[name];
  if (mode === 'reduced') {
    if (kind === 'spatial') return null;
    return { easing: 'linear', durationMs: Math.min(REDUCED_FADE_MS, simulateSpring(stiffness, base).settleMs) };
  }
  const damping = mode === 'calm' && kind === 'spatial' ? CALM_DAMPING : base;
  const profile = simulateSpring(stiffness, damping);
  return { easing: linearEasing(profile.samples), durationMs: profile.settleMs, spring: { stiffness, damping }, profile };
}

const kebab = (name: TokenName) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/**
 * The CSS custom properties for a mode: --m-<token> is the easing, --m-<token>-d the duration.
 * tokens.css holds these values (a test keeps them identical) so plain CSS can use the same tokens.
 */
export function motionCssVariables(mode: MotionMode): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const name of TOKEN_NAMES) {
    const token = resolveToken(name, mode);
    vars[`--m-${kebab(name)}`] = token ? token.easing : 'linear';
    vars[`--m-${kebab(name)}-d`] = `${token ? token.durationMs : 0}ms`;
  }
  return vars;
}
