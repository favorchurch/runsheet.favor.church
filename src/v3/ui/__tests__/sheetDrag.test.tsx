/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { installAnimate, setMotionMode, setViewport } from '../__fixtures__/animateHarness';
import { Dialog } from '../Dialog';
import {
  SHEET_FLICK_MIN_TRAVEL,
  SHEET_FLICK_SPEED,
  SHEET_SCRIM_FLOOR,
  releaseVelocity,
  sheetDismissDecision,
  sheetOffset,
  sheetScrimOpacity,
} from '../sheetDrag';

describe('sheet drag decisions (C8)', () => {
  const release = (offset: number, velocity = 0) => sheetDismissDecision({ offset, height: 500, velocity });

  it('closes when released past 30% of the height, and not at exactly 30%', () => {
    expect(release(151)).toBe(true);
    expect(release(150)).toBe(false);
    expect(release(100)).toBe(false);
  });

  it('closes on a fast flick, even a short one, but not on a jittery tap', () => {
    expect(release(60, SHEET_FLICK_SPEED + 1)).toBe(true);
    expect(release(60, SHEET_FLICK_SPEED)).toBe(false);
    expect(release(SHEET_FLICK_MIN_TRAVEL - 1, 5000)).toBe(false);
    expect(release(SHEET_FLICK_MIN_TRAVEL, 5000)).toBe(true);
  });

  it('never closes from a sheet that is up, has no height or has no finite velocity', () => {
    expect(release(-80, 5000)).toBe(false);
    expect(release(0, 5000)).toBe(false);
    expect(sheetDismissDecision({ offset: 100, height: 0, velocity: 5000 })).toBe(false);
    expect(release(60, Number.NaN)).toBe(false);
    expect(release(60, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('follows the finger down and at 15% going up', () => {
    expect(sheetOffset(120)).toBe(120);
    expect(sheetOffset(-100)).toBe(-15);
  });

  it('thins the scrim as the sheet goes down, to a quarter at most', () => {
    expect(sheetScrimOpacity(0, 500)).toBe(1);
    expect(sheetScrimOpacity(250, 500)).toBeCloseTo(0.6);
    expect(sheetScrimOpacity(5000, 500)).toBe(SHEET_SCRIM_FLOOR);
    expect(sheetScrimOpacity(-40, 500)).toBe(1);
    expect(sheetScrimOpacity(40, 0)).toBe(1);
  });

  it('reads release velocity from the last 100 ms only', () => {
    expect(releaseVelocity([])).toBe(0);
    expect(releaseVelocity([{ t: 0, y: 0 }])).toBe(0);
    expect(releaseVelocity([{ t: 0, y: 0 }, { t: 50, y: 50 }])).toBe(1000);
    // The finger waited 300 ms before lifting: only the lift is inside the window.
    expect(releaseVelocity([{ t: 0, y: 0 }, { t: 100, y: 400 }, { t: 400, y: 410 }])).toBe(0);
    expect(releaseVelocity([{ t: 0, y: 0 }, { t: 100, y: 400 }, { t: 160, y: 460 }])).toBe(1000);
    expect(releaseVelocity([{ t: 10, y: 0 }, { t: 10, y: 90 }])).toBe(0);
  });
});

class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'touch';
  }
}

/** A pointer event at a position and a time in ms (React reads a timestamp of 0 as missing, so times start at 1 s). */
function pointer(target: Element, type: string, y: number, time: number) {
  const event = new FakePointerEvent(type, { bubbles: true, clientY: y, pointerId: 1, pointerType: 'touch' });
  Object.defineProperty(event, 'timeStamp', { value: 1000 + time });
  fireEvent(target, event);
}

const HEIGHT = 500;

describe('dragging a sheet by its header', () => {
  let harness: ReturnType<typeof installAnimate>;
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');

  beforeEach(() => {
    jest.useFakeTimers();
    (window as unknown as { PointerEvent: typeof FakePointerEvent }).PointerEvent = FakePointerEvent;
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('v3-sheet') ? HEIGHT : 0;
      },
    });
    harness = installAnimate();
    setViewport(390);
    setMotionMode('expressive');
  });

  afterEach(() => {
    jest.useRealTimers();
    harness.restore();
    setMotionMode(undefined);
    if (original) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original);
  });

  function Host({ refuse = false, onClosed }: { refuse?: boolean; onClosed?: () => void }) {
    const [open, setOpen] = useState(true);
    return (
      <Dialog
        open={open}
        title="Share this runsheet"
        onClose={() => {
          onClosed?.();
          if (!refuse) setOpen(false);
        }}
      >
        <p>Body</p>
      </Dialog>
    );
  }

  const header = () => document.querySelector<HTMLElement>('.v3-sheet-h')!;
  const sheet = () => document.querySelector<HTMLElement>('.v3-sheet')!;
  const scrim = () => document.querySelector<HTMLElement>('.v3-scrim')!;
  const settle = () => act(() => void jest.advanceTimersByTime(2000));

  /** A drag at a steady pace: down at 100, then to 100 + travel over travelMs, then a pause before lifting. */
  function drag(travel: number, travelMs: number, pauseMs = 300) {
    pointer(header(), 'pointerdown', 100, 0);
    pointer(header(), 'pointermove', 100 + travel / 2, travelMs / 2);
    pointer(header(), 'pointermove', 100 + travel, travelMs);
    return () => pointer(header(), 'pointerup', 100 + travel, travelMs + pauseMs);
  }

  it('follows the finger and thins the scrim', () => {
    render(<Host />);
    drag(150, 1000);
    expect(sheet().style.translate).toBe('0 150px');
    expect(Number(scrim().style.opacity)).toBeCloseTo(1 - (150 / HEIGHT) * 0.8);
  });

  it('resists upward travel', () => {
    render(<Host />);
    drag(-100, 1000);
    expect(sheet().style.translate).toBe('0 -15px');
  });

  it('closes when dragged past 30% of its height and released slowly, without replaying an exit', () => {
    const closed = jest.fn();
    render(<Host onClosed={closed} />);
    const lift = drag(200, 2000);
    lift();
    expect(closed).not.toHaveBeenCalled();
    settle();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
  });

  it('springs back when released short of 30%', () => {
    const closed = jest.fn();
    render(<Host onClosed={closed} />);
    drag(100, 2000)();
    settle();
    expect(closed).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(sheet().style.translate).toBeFalsy();
    expect(scrim().style.opacity).toBe('');
  });

  it('closes on a fast flick that ends short of 30%', () => {
    const closed = jest.fn();
    render(<Host onClosed={closed} />);
    drag(80, 40, 0)();
    settle();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('does not treat a jittery tap as a flick', () => {
    const closed = jest.fn();
    render(<Host onClosed={closed} />);
    drag(10, 5, 0)();
    settle();
    expect(closed).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a cancelled pointer springs back even past 30%', () => {
    const closed = jest.fn();
    render(<Host onClosed={closed} />);
    drag(300, 2000);
    pointer(header(), 'pointercancel', 400, 2100);
    settle();
    expect(closed).not.toHaveBeenCalled();
    expect(sheet().style.translate).toBeFalsy();
  });

  it('comes back when the owner keeps the sheet open', () => {
    const closed = jest.fn();
    render(<Host refuse onClosed={closed} />);
    drag(300, 2000)();
    settle();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(sheet().style.translate).toBeFalsy();
    expect(scrim().style.opacity).toBe('');
  });

  it('plays the ordinary exit for a later close after a refused drag', () => {
    let refuse = true;
    function Guarded() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog open={open} title="Share this runsheet" onClose={() => (refuse ? undefined : setOpen(false))}>
          <p>Body</p>
        </Dialog>
      );
    }
    render(<Guarded />);
    drag(300, 2000)();
    settle();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    refuse = false;
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(harness.on('.v3-sheet[inert]')).toHaveLength(1);
  });

  it('does not start from a button in the header', () => {
    render(<Host />);
    const close = screen.getByRole('button', { name: 'Close' });
    pointer(close, 'pointerdown', 100, 0);
    pointer(close, 'pointermove', 300, 100);
    expect(sheet().style.translate).toBeFalsy();
  });

  it('a press on the header that never moves does nothing', () => {
    const closed = jest.fn();
    render(<Host onClosed={closed} />);
    pointer(header(), 'pointerdown', 100, 0);
    pointer(header(), 'pointerup', 100, 50);
    settle();
    expect(closed).not.toHaveBeenCalled();
    expect(sheet().style.translate).toBeFalsy();
  });

  it('reduced motion keeps the finger direct and closes without a spring', () => {
    setMotionMode('reduced');
    const closed = jest.fn();
    render(<Host onClosed={closed} />);
    drag(150, 1000);
    expect(sheet().style.translate).toBe('0 150px');
    pointer(header(), 'pointerup', 250, 1300);
    expect(closed).not.toHaveBeenCalled();
    settle();
    expect(sheet().style.translate).toBeFalsy();
    drag(300, 1000)();
    settle();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('ignores a second finger while one is dragging', () => {
    render(<Host />);
    drag(100, 1000);
    pointer(header(), 'pointerdown', 50, 1100);
    expect(sheet().style.translate).toBe('0 100px');
  });
});
