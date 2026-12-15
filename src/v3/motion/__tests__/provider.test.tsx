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
