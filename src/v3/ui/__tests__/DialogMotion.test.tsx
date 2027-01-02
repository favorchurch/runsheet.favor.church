/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { resolveToken } from '@/v3/motion';
import { installAnimate, setMotionMode, setViewport } from '../__fixtures__/animateHarness';
import { Button } from '../Button';
import { Dialog, type DialogProps } from '../Dialog';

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

function Host(props: Partial<DialogProps> & { onClosed?: () => void; refuse?: boolean }) {
  const [open, setOpen] = useState(true);
  const { onClosed, refuse, ...rest } = props;
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open</Button>
      <Dialog
        open={open}
        title="Share this runsheet"
        onClose={() => {
          onClosed?.();
          if (!refuse) setOpen(false);
        }}
        {...rest}
      >
        <p>Body</p>
      </Dialog>
    </>
  );
}

const panelAnimations = () => harness.on('[role="dialog"]');
const scrimAnimations = () => harness.on('.v3-scrim');
const ghosts = () => Array.from(document.querySelectorAll<HTMLElement>('[inert]'));

describe('bottom sheet motion (under 600, C8)', () => {
  it('rises from the bottom edge on the spatial token and fades the scrim in on effects', () => {
    render(<Host />);
    const [rise] = panelAnimations();
    const spatial = resolveToken('spatial', 'expressive')!;
    expect(rise.keyframes).toEqual([{ translate: '0 100%' }, { translate: '0 0' }]);
    expect(rise.options).toMatchObject({ duration: spatial.durationMs, easing: spatial.easing });
    const [scrim] = scrimAnimations();
    const effects = resolveToken('effects', 'expressive')!;
    expect(scrim.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(scrim.options).toMatchObject({ duration: effects.durationMs, easing: effects.easing });
  });

  it('rises with a small overshoot: the curve passes 1 before it settles', () => {
    render(<Host />);
    const easing = String(panelAnimations()[0].options.easing);
    const samples = easing.slice('linear('.length, -1).split(',').map(Number);
    expect(Math.max(...samples)).toBeGreaterThan(1);
    expect(Math.max(...samples)).toBeLessThan(1.1);
  });

  it('calm mode rises without overshoot', () => {
    setMotionMode('calm');
    render(<Host />);
    const samples = String(panelAnimations()[0].options.easing).slice('linear('.length, -1).split(',').map(Number);
    expect(Math.max(...samples)).toBeLessThanOrEqual(1);
  });

  it('leaves down on the exit curve while the real panel is gone at once', () => {
    render(<Host />);
    harness.played.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const [ghost] = ghosts().filter((node) => node.classList.contains('v3-sheet'));
    expect(ghost).toBeDefined();
    expect(ghost).toHaveAttribute('aria-hidden', 'true');
    expect(ghost).not.toHaveAttribute('role');
    const [leave] = harness.on('.v3-sheet[inert]');
    expect(leave.keyframes).toEqual([{ translate: '0 0' }, { translate: '0 105%' }]);
    expect(leave.options).toMatchObject({ duration: 200, easing: 'cubic-bezier(.3, 0, .8, .15)', fill: 'both' });
  });

  it('keeps the exit scrim on its own clock and removes both copies when they finish', async () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(ghosts()).toHaveLength(2);
    const [leave] = harness.on('.v3-sheet[inert]');
    const [fade] = harness.on('.v3-scrim[inert]');
    expect(fade.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(fade.options.duration).toBe(resolveToken('effects', 'expressive')!.durationMs);
    await act(async () => leave.finish());
    expect(ghosts()).toHaveLength(1);
    await act(async () => fade.finish());
    expect(ghosts()).toHaveLength(0);
  });

  it('reduced motion fades instead of travelling', () => {
    setMotionMode('reduced');
    render(<Host />);
    expect(panelAnimations().map((entry) => entry.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    expect(panelAnimations()[0].options).toMatchObject({ duration: 100, easing: 'linear' });
    harness.played.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(harness.on('.v3-sheet[inert]').map((entry) => entry.keyframes)).toEqual([[{ opacity: 1 }, { opacity: 0 }]]);
  });

  it('leaves nothing behind when the browser cannot animate', () => {
    harness.restore();
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(ghosts()).toHaveLength(0);
    expect(document.querySelector('.v3-sheet')).toBeNull();
  });

  it('has a grabber, and the close button, Escape and the scrim still close it', () => {
    const closed = jest.fn();
    const { unmount } = render(<Host onClosed={closed} refuse />);
    expect(document.querySelector('.v3-grab')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(document.querySelector('.v3-scrim')!);
    expect(closed).toHaveBeenCalledTimes(3);
    unmount();
  });
});

describe('dialog motion (600 and up, C9)', () => {
  beforeEach(() => setViewport(1024));

  it('scales from 92% in with a fast fade', () => {
    render(<Host />);
    const [scale, fade] = panelAnimations();
    const fast = resolveToken('spatialFast', 'expressive')!;
    expect(scale.keyframes).toEqual([{ scale: 0.92 }, { scale: 1 }]);
    expect(scale.options).toMatchObject({ duration: fast.durationMs, easing: fast.easing });
    expect(fade.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(fade.options.duration).toBe(resolveToken('effectsFast', 'expressive')!.durationMs);
  });

  it('leaves to 96% and fades out', () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const leaving = harness.on('.v3-sheet[inert]');
    expect(leaving.map((entry) => entry.keyframes)).toEqual([[{ scale: 1 }, { scale: 0.96 }], [{ opacity: 1 }, { opacity: 0 }]]);
  });

  it('leaves with its frames empty, so a video is not loaded again for the exit', () => {
    const dialog = (open: boolean) => (
      <div>
        <Dialog open={open} title="A song" onClose={() => undefined}>
          <iframe title="Video" className="ground" src="https://video.example/embed/1" />
          <iframe title="Note" srcDoc="<p>Note</p>" />
        </Dialog>
      </div>
    );
    const { rerender } = render(dialog(true));
    expect(screen.getByTitle('Video')).toHaveAttribute('src');
    // Read as each copy goes in: a frame starts to load at that moment.
    const added: string[][] = [];
    const append = jest.spyOn(Node.prototype, 'appendChild').mockImplementation(function appendChild<T extends Node>(this: Node, node: T): T {
      if (node instanceof Element && node.hasAttribute('inert')) node.querySelectorAll('iframe').forEach((frame) => added.push(frame.getAttributeNames()));
      return this.insertBefore(node, null);
    });
    try {
      rerender(dialog(false));
    } finally {
      append.mockRestore();
    }
    expect(added.map((names) => names.sort())).toEqual([['class', 'title'], ['title']]);
    expect(harness.on('.v3-sheet[inert]').length).toBeGreaterThan(0);
  });

  it('reduced motion only fades', () => {
    setMotionMode('reduced');
    render(<Host />);
    expect(panelAnimations().map((entry) => entry.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
  });

  it('has no drag handle behaviour: a header drag does nothing', () => {
    render(<Host />);
    const header = document.querySelector<HTMLElement>('.v3-sheet-h')!;
    fireEvent.pointerDown(header, { clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(header, { clientY: 300, pointerId: 1 });
    expect(document.querySelector<HTMLElement>('.v3-sheet')!.style.translate).toBeFalsy();
  });
});

describe('full panels', () => {
  it('slide in from the right from 600 and have no grabber', () => {
    setViewport(1024);
    render(<Host size="full" />);
    expect(panelAnimations()[0].keyframes).toEqual([{ translate: '100% 0' }, { translate: '0 0' }]);
    expect(document.querySelector('.v3-grab')).toBeNull();
  });

  it('fade in under 600 and cannot be dragged', () => {
    render(<Host size="full" />);
    expect(panelAnimations().map((entry) => entry.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    const header = document.querySelector<HTMLElement>('.v3-sheet-h')!;
    fireEvent.pointerDown(header, { clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(header, { clientY: 300, pointerId: 1 });
    expect(document.querySelector<HTMLElement>('.v3-sheet')!.style.translate).toBeFalsy();
  });
});

describe('overlay animations only use transform properties and opacity (S2)', () => {
  it('never animates a colour or layout property', () => {
    for (const width of [390, 1024]) {
      setViewport(width);
      harness.played.length = 0;
      const { unmount } = render(<Host />);
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      const keys = new Set(harness.played.flatMap((entry) => entry.keyframes.flatMap((frame) => Object.keys(frame))));
      expect([...keys].sort()).toEqual(width === 390 ? ['opacity', 'translate'] : ['opacity', 'scale']);
      unmount();
    }
  });
});
