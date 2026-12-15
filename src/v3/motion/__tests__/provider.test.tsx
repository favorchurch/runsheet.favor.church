/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MotionProvider, useMotion } from '../MotionProvider';
import { MotionTokensGallery } from '../fixtures/MotionTokens';
import { TOKEN_NAMES } from '../tokens';

let reduced = false;
const listeners = new Set<() => void>();

beforeEach(() => {
  reduced = false;
  listeners.clear();
  window.matchMedia = jest.fn((query: string) => ({
    get matches() {
      return reduced && query.includes('prefers-reduced-motion');
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  })) as unknown as typeof window.matchMedia;
});

function Probe() {
  const { mode, token } = useMotion();
  return (
    <p data-testid="probe">
      {mode}:{token('spatial')?.durationMs ?? 'none'}
    </p>
  );
}

function Animator({ onReady }: { onReady: (api: ReturnType<typeof useMotion>) => void }) {
  onReady(useMotion());
  return null;
}

function fakeAnimatable() {
  const calls: { keyframes: unknown[]; options: KeyframeAnimationOptions }[] = [];
  const el = {
    animate: jest.fn((keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      calls.push({ keyframes, options });
      return { finished: Promise.resolve(), cancel: () => undefined } as unknown as Animation;
    }),
  };
  return { el, calls };
}

describe('MotionProvider modes on the DOM', () => {
  const marked = (props: { preference?: 'system' | 'expressive' | 'reduced'; serviceRunning?: boolean }) => {
    const { container, unmount } = render(<MotionProvider {...props}>x</MotionProvider>);
    const value = container.firstElementChild?.getAttribute('data-motion');
    const root = document.documentElement.dataset.motion;
    unmount();
    return [value, root];
  };

  it('marks the wrapper and the document element with the mode', () => {
    expect(marked({})).toEqual(['expressive', 'expressive']);
    expect(marked({ serviceRunning: true })).toEqual(['calm', 'calm']);
    expect(marked({ preference: 'reduced' })).toEqual(['reduced', 'reduced']);
    expect(marked({ preference: 'reduced', serviceRunning: true })).toEqual(['reduced', 'reduced']);
    reduced = true;
    expect(marked({})).toEqual(['reduced', 'reduced']);
    expect(marked({ serviceRunning: true })).toEqual(['reduced', 'reduced']);
    expect(marked({ preference: 'expressive' })).toEqual(['expressive', 'expressive']);
  });

  it('clears the document element mark on unmount and restores an earlier one', () => {
    const { unmount } = render(<MotionProvider>x</MotionProvider>);
    unmount();
    expect(document.documentElement.dataset.motion).toBeUndefined();
    document.documentElement.dataset.motion = 'calm';
    render(<MotionProvider>x</MotionProvider>).unmount();
    expect(document.documentElement.dataset.motion).toBe('calm');
    delete document.documentElement.dataset.motion;
  });

  it('works where matchMedia is missing, as expressive', () => {
    (window as unknown as { matchMedia?: unknown }).matchMedia = undefined;
    const { container } = render(
      <MotionProvider>
        <Probe />
      </MotionProvider>,
    );
    expect(container.firstElementChild).toHaveAttribute('data-motion', 'expressive');
  });

  it('subscribes through addListener where addEventListener does not exist', () => {
    const added = jest.fn();
    const removed = jest.fn();
    window.matchMedia = jest.fn(() => ({ matches: false, addListener: added, removeListener: removed })) as unknown as typeof window.matchMedia;
    const { unmount } = render(<MotionProvider>x</MotionProvider>);
    expect(added).toHaveBeenCalledTimes(1);
    unmount();
    expect(removed).toHaveBeenCalledTimes(1);
  });
});

describe('useMotion helpers use the resolved mode', () => {
  const grab = (props: { serviceRunning?: boolean }) => {
    let api!: ReturnType<typeof useMotion>;
    render(
      <MotionProvider {...props}>
        <Animator onReady={(value) => (api = value)} />
      </MotionProvider>,
    );
    return api;
  };

  it('plays spatial springs in expressive mode and nothing under reduced motion', () => {
    const expressive = fakeAnimatable();
    grab({}).animate(expressive.el, [{ translate: '0 0' }, { translate: '9px 0' }], 'spatial');
    expect(expressive.calls[0].options.duration).toBe(487);

    reduced = true;
    const none = fakeAnimatable();
    grab({}).animate(none.el, [{ translate: '0 0' }, { translate: '9px 0' }], 'spatial');
    expect(none.el.animate).not.toHaveBeenCalled();
  });

  it('fades effects for 100 ms linear under reduced motion', () => {
    reduced = true;
    const { el, calls } = fakeAnimatable();
    grab({}).animate(el, [{ opacity: 0 }, { opacity: 1 }], 'effects');
    expect(calls[0].options).toMatchObject({ duration: 100, easing: 'linear' });
    const faded = fakeAnimatable();
    grab({}).fade(faded.el, 0, 1, 400);
    expect(faded.calls[0].options.duration).toBe(100);
  });

  it('runs spatial springs at damping 1 for a running service', () => {
    const { el, calls } = fakeAnimatable();
    grab({ serviceRunning: true }).animate(el, [{ translate: '0 0' }, { translate: '9px 0' }], 'spatialFast');
    expect(calls[0].options.duration).toBe(417);
  });

  it('passes a delay through', () => {
    const { el, calls } = fakeAnimatable();
    grab({}).animate(el, [{ opacity: 0 }, { opacity: 1 }], 'effects', { delayMs: 40 });
    expect(calls[0].options.delay).toBe(40);
  });

  it('snaps springTo under reduced motion and springs otherwise', () => {
    reduced = true;
    const set = jest.fn();
    const done = jest.fn();
    grab({}).springTo({ from: 0, to: 50, set, done });
    expect(set).toHaveBeenCalledWith(50);
    expect(done).toHaveBeenCalledTimes(1);

    reduced = false;
    const live = jest.fn();
    const handle = grab({}).springTo({ from: 0, to: 50, set: live, scheduler: { now: () => 0, request: () => 1, cancel: () => undefined } });
    expect(live).not.toHaveBeenCalled();
    handle.stop();
  });
});

describe('MotionProvider', () => {
  it('marks the subtree with the resolved mode and exposes it', () => {
    const { container } = render(
      <MotionProvider>
        <Probe />
      </MotionProvider>,
    );
    expect(container.firstElementChild).toHaveAttribute('data-motion', 'expressive');
    expect(screen.getByTestId('probe')).toHaveTextContent('expressive:487');
  });

  it('is calm for a running service', () => {
    render(
      <MotionProvider serviceRunning>
        <Probe />
      </MotionProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('calm:542');
  });

  it('is reduced when the system asks, and follows a change while mounted', () => {
    reduced = true;
    render(
      <MotionProvider>
        <Probe />
      </MotionProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('reduced:none');
  });

  it('reacts to the system setting flipping', () => {
    render(
      <MotionProvider>
        <Probe />
      </MotionProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('expressive');
    act(() => {
      reduced = true;
      listeners.forEach((listener) => listener());
    });
    expect(screen.getByTestId('probe')).toHaveTextContent('reduced');
  });

  it('refuses to be used outside a provider', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow('useMotion must be used inside a MotionProvider');
    error.mockRestore();
  });
});

describe('motion-tokens fixture', () => {
  it('lists every token with its derived timings', () => {
    render(<MotionTokensGallery />);
    expect(document.querySelectorAll('[data-token]')).toHaveLength(TOKEN_NAMES.length);
    expect(screen.getByTestId('spatialFast-spec')).toHaveTextContent('stiffness 800, damping 0.6, 90% at 83 ms, settles 433 ms, overshoot 8.2%');
    expect(screen.getByTestId('effects-spec')).toHaveTextContent('overshoot none');
    expect(screen.getByTestId('exit-spec')).toHaveTextContent('200 ms');
  });

  it('switches to calm and reduced', () => {
    render(<MotionTokensGallery />);
    fireEvent.click(screen.getByLabelText('Running service (calm)'));
    expect(screen.getByTestId('motion-mode')).toHaveTextContent('Mode: calm');
    expect(screen.getByTestId('spatialFast-spec')).toHaveTextContent('damping 1, 90% at 142 ms, settles 417 ms, overshoot none');
    fireEvent.click(screen.getByLabelText('Reduced'));
    expect(screen.getByTestId('motion-mode')).toHaveTextContent('Mode: reduced');
    expect(screen.getByTestId('spatial-spec')).toHaveTextContent('no spatial motion');
    expect(screen.getByTestId('effects-spec')).toHaveTextContent('linear, 100 ms');
  });
});
