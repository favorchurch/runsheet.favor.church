/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { resolveToken } from '@/v3/motion';
import { installAnimate, setMotionMode, setViewport } from '../__fixtures__/animateHarness';
import { Button } from '../Button';
import { Toast } from '../Toast';

let harness: ReturnType<typeof installAnimate>;

beforeEach(() => {
  harness = installAnimate();
  setViewport(390);
  setMotionMode('expressive');
});

afterEach(() => {
  harness.restore();
  setMotionMode(undefined);
});

function Host({ onUndo }: { onUndo?: () => void }) {
  const [shown, setShown] = useState(true);
  return (
    <>
      {shown ? (
        <Toast action={<button type="button" onClick={onUndo}>Undo</button>}>Activity deleted</Toast>
      ) : null}
      <Button onClick={() => setShown(false)}>Dismiss</Button>
    </>
  );
}

describe('toast motion (C11)', () => {
  it('is a polite status with its action', () => {
    render(<Host />);
    expect(screen.getByRole('status')).toHaveTextContent('Activity deleted');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('rises 20 px from 96% on the fast spatial token and fades in', () => {
    render(<Host />);
    const [rise, fade] = harness.played;
    const fast = resolveToken('spatialFast', 'expressive')!;
    expect(rise.el).toBe(screen.getByRole('status'));
    expect(rise.keyframes).toEqual([
      { translate: '0 20px', scale: 0.96 },
      { translate: '0 0', scale: 1 },
    ]);
    expect(rise.options).toMatchObject({ duration: fast.durationMs, easing: fast.easing });
    expect(fade.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });

  it('leaves down 12 px as an unreachable copy and removes it when done', async () => {
    render(<Host />);
    harness.played.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    const ghost = document.querySelector<HTMLElement>('.v3-toast[inert]')!;
    expect(ghost).toHaveTextContent('Activity deleted');
    expect(ghost).toHaveAttribute('aria-hidden', 'true');
    expect(ghost).not.toHaveAttribute('role');
    expect(ghost).not.toHaveAttribute('aria-live');
    expect(harness.played.map((entry) => entry.keyframes)).toEqual([[{ translate: '0 0' }, { translate: '0 12px' }], [{ opacity: 1 }, { opacity: 0 }]]);
    await act(async () => harness.finishAll());
    expect(document.querySelector('.v3-toast')).toBeNull();
  });

  it('reduced motion fades only', async () => {
    setMotionMode('reduced');
    render(<Host />);
    expect(harness.played.map((entry) => entry.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    harness.played.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(harness.played.map((entry) => entry.keyframes)).toEqual([[{ opacity: 1 }, { opacity: 0 }]]);
  });

  it('plays its exit when the screen holding it unmounts, and drops the copy when it ends', async () => {
    const { unmount, container } = render(<Host />);
    harness.played.length = 0;
    unmount();
    expect(container.querySelector('.v3-toast[inert]')).not.toBeNull();
    await act(async () => harness.finishAll());
    expect(container.querySelector('.v3-toast')).toBeNull();
  });

  it('draws no copy when the element that held it is already gone from the page', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { unmount } = render(<Toast>Saved</Toast>, { container: host });
    host.remove();
    unmount();
    expect(document.querySelector('.v3-toast')).toBeNull();
  });

  it('leaves nothing behind when the browser cannot animate', () => {
    harness.restore();
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(document.querySelector('.v3-toast')).toBeNull();
  });
});
