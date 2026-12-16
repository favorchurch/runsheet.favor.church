import fs from 'fs';
import path from 'path';
import { ANIMATABLE_PROPERTIES, animate, assertAnimatable, fade, NO_MOTION, springTo, type Scheduler } from '../animate';
import { REDUCED_FADE_MS } from '../tokens';

function fakeElement() {
  const calls: { keyframes: unknown[]; options: KeyframeAnimationOptions }[] = [];
  const cancel = jest.fn();
  const el = {
    animate: jest.fn((keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      calls.push({ keyframes, options });
      return { finished: Promise.resolve(), cancel } as unknown as Animation;
    }),
  };
  return { el, calls, cancel };
}

describe('only transform-type properties, clip-path and opacity animate (SPEC 14.2, 14.20 S2)', () => {
  it('allows exactly translate, scale, rotate, transform, clipPath and opacity', () => {
    expect([...ANIMATABLE_PROPERTIES].sort()).toEqual(['clipPath', 'opacity', 'rotate', 'scale', 'transform', 'translate']);
  });

  it('accepts those properties and the keyframe control keys', () => {
    expect(() =>
      assertAnimatable([{ translate: '0 0', scale: 0.96, opacity: 0, rotate: '0deg', transform: 'none', clipPath: 'inset(0)', offset: 0, easing: 'linear' }]),
    ).not.toThrow();
  });

  it.each(['backgroundColor', 'color', 'borderColor', 'outlineColor', 'height', 'width', 'top', 'left', 'margin', 'boxShadow', 'filter', 'fill'])(
    'refuses %s',
    (property) => {
      expect(() => assertAnimatable([{ opacity: 0 }, { [property]: 'x' }])).toThrow(/may only animate/);
    },
  );

  it('refuses a colour in a call to animate, in every mode, before running anything', () => {
    const { el } = fakeElement();
    for (const mode of ['expressive', 'calm', 'reduced'] as const) {
      expect(() => animate(el, [{ backgroundColor: 'red' } as never], 'effects', { mode })).toThrow();
      expect(() => animate(el, [{ opacity: 0 }, { borderColor: 'red' } as never], 'spatial', { mode })).toThrow();
    }
    expect(el.animate).not.toHaveBeenCalled();
  });

  it('has no stylesheet or transition declarations of its own in the module sources', () => {
    const dir = path.resolve(__dirname, '..');
    const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('__tests__'));
    expect(files.length).toBeGreaterThan(8);
    expect(files).toContain(path.join('fixtures', 'MotionTokens.tsx'));
    for (const file of files) {
      const source = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(source).not.toMatch(/@keyframes|\btransition\b|will-change|background-color|backgroundColor|borderColor|border-color/);
    }
  });
});

describe('animate', () => {
  it('plays the token spring easing and derived duration', () => {
    const { el, calls } = fakeElement();
    animate(el, [{ translate: '0 0' }, { translate: '10px 0' }], 'spatialFast', { mode: 'expressive', delayMs: 40 });
    expect(calls[0].options.duration).toBe(433);
    expect(String(calls[0].options.easing)).toMatch(/^linear\(0,/);
    expect(calls[0].options.delay).toBe(40);
    expect(calls[0].options.fill).toBe('backwards');
  });

  it('runs spatial tokens at damping 1 in calm mode', () => {
    const { el, calls } = fakeElement();
    animate(el, [{ translate: '0 0' }, { translate: '10px 0' }], 'spatialFast', { mode: 'calm' });
    expect(calls[0].options.duration).toBe(417);
  });

  it('does not run spatial tokens in reduced mode: the element is at its end state', () => {
    const { el } = fakeElement();
    const handle = animate(el, [{ translate: '0 0' }, { translate: '10px 0' }], 'spatial', { mode: 'reduced' });
    expect(handle).toBe(NO_MOTION);
    expect(el.animate).not.toHaveBeenCalled();
  });

  it('fades effect tokens for 100 ms linear with no delay in reduced mode', () => {
    const { el, calls } = fakeElement();
    animate(el, [{ opacity: 0 }, { opacity: 1 }], 'effects', { mode: 'reduced', delayMs: 120 });
    expect(calls[0].options).toMatchObject({ duration: REDUCED_FADE_MS, easing: 'linear', delay: 0 });
  });

  it('drops spatial properties from effect and exit keyframes in reduced mode, keeping the fade', () => {
    for (const name of ['exit', 'effects', 'effectsFast'] as const) {
      const { el, calls } = fakeElement();
      animate(
        el,
        [
          { translate: '0 0', scale: 1, rotate: '0deg', transform: 'none', clipPath: 'inset(0)', opacity: 1 },
          { translate: '300px 0', scale: 0.9, rotate: '5deg', transform: 'none', clipPath: 'inset(10%)', opacity: 0 },
        ],
        name,
        { mode: 'reduced' },
      );
      expect(calls[0].keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
      expect(calls[0].options).toMatchObject({ duration: 100, easing: 'linear' });
    }
  });

  it('plays nothing in reduced mode when the keyframes carry no fade', () => {
    const { el } = fakeElement();
    expect(animate(el, [{ translate: '0 0' }, { translate: '9px 0' }], 'effects', { mode: 'reduced' })).toBe(NO_MOTION);
    expect(el.animate).not.toHaveBeenCalled();
  });

  it('keeps the spatial properties in expressive and calm mode', () => {
    for (const mode of ['expressive', 'calm'] as const) {
      const { el, calls } = fakeElement();
      animate(el, [{ translate: '0 0', opacity: 0 }, { translate: '9px 0', opacity: 1 }], 'exit', { mode });
      expect(calls[0].keyframes[1]).toEqual({ translate: '9px 0', opacity: 1 });
    }
  });

  it('rejects the hyphenated clip-path key, which Web Animations would ignore', () => {
    expect(() => assertAnimatable([{ 'clip-path': 'inset(0)' }])).toThrow(/clip-path/);
  });

  it('returns NO_MOTION for a missing element or one without the Web Animations API', () => {
    expect(animate(null, [{ opacity: 0 }], 'effects', { mode: 'expressive' })).toBe(NO_MOTION);
    expect(animate({}, [{ opacity: 0 }], 'effects', { mode: 'expressive' })).toBe(NO_MOTION);
  });

  it('returns NO_MOTION when the browser rejects the keyframes', () => {
    const el = {
      animate: () => {
        throw new Error('bad keyframes');
      },
    };
    expect(animate(el, [{ opacity: 0 }], 'effects', { mode: 'expressive' })).toBe(NO_MOTION);
  });

  it('exposes cancel and a finished promise that never rejects', async () => {
    const cancel = jest.fn();
    const el = { animate: () => ({ finished: Promise.reject(new Error('cancelled')), cancel }) as unknown as Animation };
    const handle = animate(el, [{ opacity: 0 }], 'effects', { mode: 'expressive' });
    await expect(handle.finished).resolves.toBeUndefined();
    handle.cancel();
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

describe('fade', () => {
  it('uses the given length, linear, with the delay', () => {
    const { el, calls } = fakeElement();
    fade(el, 1, 0, 90, { mode: 'expressive' });
    fade(el, 0, 1, 90, { mode: 'expressive', delayMs: 70 });
    expect(calls[0].options).toMatchObject({ duration: 90, easing: 'linear', delay: 0 });
    expect(calls[1].options.delay).toBe(70);
  });

  it('caps at 100 ms and drops the delay in reduced mode', () => {
    const { el, calls } = fakeElement();
    fade(el, 0, 1, 400, { mode: 'reduced', delayMs: 200 });
    expect(calls[0].options).toMatchObject({ duration: 100, delay: 0 });
  });

  it('is 100 ms linear in reduced mode whatever length was asked for', () => {
    const { el, calls } = fakeElement();
    fade(el, 0, 1, 70, { mode: 'reduced' });
    expect(calls[0].options).toMatchObject({ duration: 100, easing: 'linear' });
  });
});

/** A scheduler the test steps by hand, 16 ms a frame. */
function manualScheduler() {
  let clock = 0;
  let pending: ((time: number) => void) | null = null;
  const scheduler: Scheduler = {
    now: () => clock,
    request: (callback) => {
      pending = callback;
      return 1;
    },
    cancel: () => {
      pending = null;
    },
  };
  return {
    scheduler,
    frame() {
      const callback = pending;
      pending = null;
      clock += 16;
      callback?.(clock);
    },
    isPending: () => pending !== null,
  };
}

function run(options: Partial<Parameters<typeof springTo>[0]> & { mode: 'expressive' | 'calm' | 'reduced' }) {
  const manual = manualScheduler();
  const positions: number[] = [];
  const done = jest.fn();
  const handle = springTo({ from: 0, to: 100, set: (x) => positions.push(x), done, scheduler: manual.scheduler, ...options });
  let frames = 0;
  while (manual.isPending() && frames++ < 400) manual.frame();
  return { positions, done, handle, frames };
}

describe('springTo (gesture release)', () => {
  it('settles exactly on the target and calls done once', () => {
    const { positions, done } = run({ mode: 'expressive' });
    expect(positions[positions.length - 1]).toBe(100);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('overshoots with spatialFast in expressive mode', () => {
    expect(Math.max(...run({ mode: 'expressive' }).positions)).toBeGreaterThan(100);
  });

  it('does not overshoot in calm mode', () => {
    expect(Math.max(...run({ mode: 'calm' }).positions)).toBeLessThanOrEqual(100);
  });

  it('carries the finger velocity into the settle', () => {
    const still = run({ mode: 'expressive' }).positions[0];
    const flung = run({ mode: 'expressive', velocity: 2000 }).positions[0];
    expect(flung).toBeGreaterThan(still);
  });

  it('snaps straight to the end state in reduced mode without scheduling a frame', () => {
    const manual = manualScheduler();
    const set = jest.fn();
    const done = jest.fn();
    const request = jest.spyOn(manual.scheduler, 'request');
    springTo({ from: 0, to: 100, mode: 'reduced', set, done, scheduler: manual.scheduler });
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(100);
    expect(done).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
  });

  it('stops without finishing when stopped mid-flight', () => {
    const manual = manualScheduler();
    const positions: number[] = [];
    const done = jest.fn();
    const handle = springTo({ from: 0, to: 100, mode: 'expressive', set: (x) => positions.push(x), done, scheduler: manual.scheduler });
    manual.frame();
    handle.stop();
    const seen = positions.length;
    manual.frame();
    expect(positions).toHaveLength(seen);
    expect(done).not.toHaveBeenCalled();
    expect(manual.isPending()).toBe(false);
  });

  it('uses the spring named by the caller', () => {
    const slow = run({ mode: 'expressive', name: 'spatialSlow' });
    const fast = run({ mode: 'expressive' });
    expect(slow.frames).toBeGreaterThan(fast.frames);
    const peak = (positions: number[]) => Math.max(...positions);
    expect(peak(slow.positions)).toBeGreaterThan(100);
    expect(peak(slow.positions)).toBeLessThan(peak(fast.positions));
  });

  it('reads a NaN release velocity as still and finishes', () => {
    const { positions, done } = run({ mode: 'expressive', velocity: NaN });
    expect(positions.every(Number.isFinite)).toBe(true);
    expect(positions[positions.length - 1]).toBe(100);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('snaps to the target when the start is not a number', () => {
    const manual = manualScheduler();
    const set = jest.fn();
    const done = jest.fn();
    springTo({ from: NaN, to: 100, mode: 'expressive', set, done, scheduler: manual.scheduler });
    expect(set).toHaveBeenCalledWith(100);
    expect(done).toHaveBeenCalledTimes(1);
    expect(manual.isPending()).toBe(false);
  });

  it('never runs longer than 3 s even if it cannot settle', () => {
    // Rest thresholds nothing can meet: only the time cap ends it.
    const { positions, done, frames } = run({ mode: 'expressive', restDelta: 0, restSpeed: 0 });
    expect(done).toHaveBeenCalledTimes(1);
    expect(positions[positions.length - 1]).toBe(100);
    expect(frames).toBeLessThanOrEqual(200);
  });

  it('animates a small travel such as a press-in scale when given matching rest thresholds', () => {
    const coarse = run({ mode: 'expressive', from: 0.985, to: 1 });
    expect(coarse.positions).toEqual([1]);
    const fine = run({ mode: 'expressive', from: 0.985, to: 1, restDelta: 0.001, restSpeed: 0.05 });
    expect(fine.positions.length).toBeGreaterThan(5);
    expect(fine.positions[fine.positions.length - 1]).toBe(1);
  });

  it('is already at rest when started on the target', () => {
    const { positions, done } = run({ mode: 'expressive', from: 100, to: 100 });
    expect(positions).toEqual([100]);
    expect(done).toHaveBeenCalledTimes(1);
  });
});
