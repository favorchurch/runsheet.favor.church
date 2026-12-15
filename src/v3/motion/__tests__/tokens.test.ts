import { resolveToken, motionCssVariables, SPRING_TOKENS, TOKEN_NAMES, type SpringTokenName } from '../tokens';
import { simulateSpring } from '../spring';

/** SPEC 14.2 table, typed in from the spec (not read from the implementation). */
const SPEC_TABLE: [SpringTokenName, number, number, number, number, number][] = [
  // token, stiffness, damping ratio, reaches 90% (ms), settles (ms), overshoot (%)
  ['spatialFast', 800, 0.6, 83, 433, 8.2],
  ['spatial', 380, 0.72, 138, 487, 3.1],
  ['spatialSlow', 200, 0.75, 196, 650, 2.3],
  ['effectsFast', 3800, 1, 67, 250, 0],
  ['effects', 1600, 1, 100, 329, 0],
  ['effectsSlow', 800, 1, 142, 417, 0],
];
const within5 = (actual: number, expected: number) => Math.abs(actual - expected) <= expected * 0.05;

describe('spring tokens (SPEC 14.2)', () => {
  it.each(SPEC_TABLE)('%s: stiffness %i, damping %f, 90%% in %i ms, settles in %i ms', (name, stiffness, damping, t90, settle, overshoot) => {
    expect(SPRING_TOKENS[name].stiffness).toBe(stiffness);
    expect(SPRING_TOKENS[name].damping).toBe(damping);
    const profile = simulateSpring(stiffness, damping);
    expect(within5(profile.t90Ms, t90)).toBe(true);
    expect(within5(profile.settleMs, settle)).toBe(true);
    expect(Number((profile.overshoot * 100).toFixed(1))).toBe(overshoot);
    // The animation runs for the derived settle time.
    expect(resolveToken(name, 'expressive')?.durationMs).toBe(profile.settleMs);
  });

  it('reproduces the derived times of the SPEC table exactly', () => {
    for (const [name, , , t90, settle] of SPEC_TABLE) {
      const { stiffness, damping } = SPRING_TOKENS[name];
      const profile = simulateSpring(stiffness, damping);
      expect([name, profile.t90Ms, profile.settleMs]).toEqual([name, t90, settle]);
    }
    expect(simulateSpring(800, 1)).toMatchObject({ t90Ms: 142, settleMs: 417 });
    expect(simulateSpring(380, 1)).toMatchObject({ t90Ms: 200, settleMs: 542 });
    expect(simulateSpring(200, 1)).toMatchObject({ t90Ms: 279, settleMs: 704 });
  });

  it('marks spatial springs as the ones that may overshoot and effect springs as never overshooting', () => {
    for (const name of TOKEN_NAMES) {
      if (name === 'exit') continue;
      const { kind, stiffness, damping } = SPRING_TOKENS[name];
      const { overshoot } = simulateSpring(stiffness, damping);
      if (kind === 'effects') expect(overshoot).toBe(0);
      else expect(overshoot).toBeGreaterThan(0.02);
    }
  });

  it('keeps effect springs at damping ratio 1', () => {
    expect(SPEC_TABLE.filter(([name]) => name.startsWith('effects')).every(([, , damping]) => damping === 1)).toBe(true);
    for (const name of ['effectsFast', 'effects', 'effectsSlow'] as const) expect(SPRING_TOKENS[name].damping).toBe(1);
  });

  it('samples every spring from 0 to exactly 1 for a CSS linear() easing', () => {
    for (const name of TOKEN_NAMES) {
      const token = resolveToken(name, 'expressive');
      expect(token).not.toBeNull();
      if (name === 'exit') continue;
      expect(token?.easing).toMatch(/^linear\(0,.*,1\)$/);
    }
  });

  it('exit is the 200 ms cubic-bezier with no overshoot', () => {
    expect(resolveToken('exit', 'expressive')).toEqual({ easing: 'cubic-bezier(.3, 0, .8, .15)', durationMs: 200 });
    expect(resolveToken('exit', 'calm')).toEqual(resolveToken('exit', 'expressive'));
  });
});

describe('calm mode', () => {
  it.each([
    ['spatialFast', 417],
    ['spatial', 542],
    ['spatialSlow', 704],
  ] as const)('%s uses damping 1 and settles in %i ms', (name, settle) => {
    const token = resolveToken(name, 'calm');
    expect(token?.spring?.damping).toBe(1);
    expect(token?.spring?.stiffness).toBe(SPRING_TOKENS[name].stiffness);
    expect(within5(token?.durationMs ?? 0, settle)).toBe(true);
    expect(token?.profile?.overshoot).toBe(0);
    // No sample rises above the target.
    expect(Math.max(...(token?.profile?.samples ?? [2]))).toBeLessThanOrEqual(1);
  });

  it('leaves effect springs unchanged', () => {
    for (const name of ['effectsFast', 'effects', 'effectsSlow'] as const) {
      expect(resolveToken(name, 'calm')).toEqual(resolveToken(name, 'expressive'));
    }
  });
});

describe('reduced mode', () => {
  it.each(['spatialFast', 'spatial', 'spatialSlow'] as const)('removes spatial motion for %s', (name) => {
    expect(resolveToken(name, 'reduced')).toBeNull();
  });

  it.each(['effectsFast', 'effects', 'effectsSlow', 'exit'] as const)('fades %s for 100 ms linear', (name) => {
    expect(resolveToken(name, 'reduced')).toEqual({ easing: 'linear', durationMs: 100 });
  });
});

describe('motionCssVariables', () => {
  it('names an easing and a duration per token', () => {
    const vars = motionCssVariables('expressive');
    expect(Object.keys(vars)).toHaveLength(TOKEN_NAMES.length * 2);
    expect(vars['--m-spatial-fast-d']).toBe('433ms');
    expect(vars['--m-effects-slow-d']).toBe('417ms');
    expect(vars['--m-exit']).toBe('cubic-bezier(.3, 0, .8, .15)');
  });

  it('zeroes spatial durations when reduced', () => {
    const vars = motionCssVariables('reduced');
    expect(vars['--m-spatial-d']).toBe('0ms');
    expect(vars['--m-effects-d']).toBe('100ms');
  });
});
