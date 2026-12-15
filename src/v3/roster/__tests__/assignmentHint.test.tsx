/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { setMotionMode, setViewport } from '@/v3/ui/__fixtures__/animateHarness';
import { HINT_STORAGE_KEY } from '@/v3/motion';
import { FIXTURE_TODAY, volunteerAssignments } from '../fixtureData';
import { RosterScreen, type RosterScreenProps } from '../RosterScreen';
import { measureRows, pointer, rowFor, travelOf } from '../__fixtures__/swipeHarness';

const YOUTH = 'Favor Youth Night · 7:00 PM';
const TIP = 'Swipe right to accept. Swipe left to decline.';

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  setViewport(width);
}

/** Rows measure as visible, between the page bar and the tab bar. */
function layOut(top = 200) {
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const visible = this.classList.contains('v3-asg-sw');
    return {
      top: visible ? top : 0,
      bottom: visible ? top + 100 : 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON() {},
    } as DOMRect;
  });
}

function renderRoster(props: Partial<RosterScreenProps> = {}) {
  const respond = jest.fn(() => new Promise<never>(() => undefined));
  const view = render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={{ state: 'ready', assignments: volunteerAssignments() }}
      respond={respond}
      online
      {...props}
    />,
  );
  return { respond, ...view };
}

/** Run the clock in 16 ms frames and note the first row's travel at each one. */
function travelOver(ms: number): number[] {
  const seen: number[] = [];
  for (let t = 0; t < ms; t += 16) {
    act(() => {
      jest.advanceTimersByTime(16);
    });
    seen.push(travelOf(rowFor(YOUTH)));
  }
  return seen;
}

let restoreWidth: () => void;
beforeEach(() => {
  jest.useFakeTimers();
  restoreWidth = measureRows();
  setWidth(390);
  setMotionMode('expressive');
  layOut();
  window.localStorage.clear();
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  restoreWidth();
  setMotionMode(undefined);
  setWidth(1024);
});

describe('the first-use hint for assignments (SPEC 14.8)', () => {
  it('shows the tip line 0.7 s after arriving, and not before', () => {
    renderRoster();
    expect(screen.queryByText(TIP)).toBeNull();
    act(() => {
      jest.advanceTimersByTime(699);
    });
    expect(screen.queryByText(TIP)).toBeNull();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.getByRole('note')).toHaveTextContent(TIP);
    expect(screen.getByRole('button', { name: 'Got it' })).toBeInTheDocument();
  });

  it('stays until dismissed, blocks nothing, and is not shown again to the same person', () => {
    const first = renderRoster();
    act(() => {
      jest.advanceTimersByTime(800);
    });
    expect(screen.getByRole('note')).toBeInTheDocument();
    // Scrolling and tapping the rows do not dismiss it.
    fireEvent.scroll(window);
    expect(screen.getByRole('note')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('note')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(HINT_STORAGE_KEY) ?? '{}')).toEqual({ assignments: true });
    first.unmount();
    renderRoster();
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('the first fully visible eligible row slides to show Accept, returns, shows Decline, returns', () => {
    const { respond } = renderRoster();
    act(() => {
      jest.advanceTimersByTime(700);
    });
    const seen = travelOver(4000);
    expect(Math.max(...seen)).toBeGreaterThan(100);
    expect(Math.min(...seen)).toBeLessThan(-100);
    // Accept first, then home, then Decline, then home for good.
    const firstRight = seen.findIndex((value) => value > 100);
    const firstLeft = seen.findIndex((value) => value < -100);
    expect(firstRight).toBeGreaterThanOrEqual(0);
    expect(firstLeft).toBeGreaterThan(firstRight);
    expect(seen.slice(firstRight, firstLeft).some((value) => value === 0)).toBe(true);
    expect(seen[seen.length - 1]).toBe(0);
    // It only moves the row. It cannot run an action.
    expect(respond).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    // The other rows did not move.
    expect(travelOf(rowFor('Sunday Service · 11:00 AM'))).toBe(0);
  });

  it('any touch stops it and puts the row back', () => {
    renderRoster();
    act(() => {
      jest.advanceTimersByTime(700);
    });
    const early = travelOver(700);
    expect(Math.max(...early)).toBeGreaterThan(20);
    pointer(document.body, 'pointerdown', 10, 10, 0);
    const after = travelOver(1500);
    expect(after[after.length - 1]).toBe(0);
    expect(Math.min(...after)).toBeGreaterThanOrEqual(0);
    expect(Math.abs(Math.min(...travelOver(3000)))).toBe(0);
  });

  it('reduced motion shows the tip line only', () => {
    setMotionMode('reduced');
    renderRoster();
    act(() => {
      jest.advanceTimersByTime(700);
    });
    expect(screen.getByRole('note')).toHaveTextContent(TIP);
    expect(travelOver(4000).every((value) => value === 0)).toBe(true);
  });

  it('waits for the first scroll that brings an eligible row in view', () => {
    layOut(-500);
    renderRoster();
    act(() => {
      jest.advanceTimersByTime(700);
    });
    expect(screen.getByRole('note')).toBeInTheDocument();
    expect(travelOver(1500).every((value) => value === 0)).toBe(true);
    layOut(200);
    fireEvent.scroll(window);
    act(() => {
      jest.advanceTimersByTime(260);
    });
    expect(Math.max(...travelOver(1500))).toBeGreaterThan(100);
  });

  it('is never shown on a desktop layout, and that does not use up the one showing', () => {
    setWidth(1200);
    const desktop = renderRoster();
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(screen.queryByRole('note')).toBeNull();
    expect(window.localStorage.getItem(HINT_STORAGE_KEY)).toBeNull();
    desktop.unmount();
    setWidth(390);
    renderRoster();
    act(() => {
      jest.advanceTimersByTime(700);
    });
    expect(screen.getByRole('note')).toBeInTheDocument();
  });

  it('is not shown while a sheet is open, or when no row can be swiped', () => {
    const open = renderRoster({ initial: { sheet: { kind: 'detail', id: 102 } } });
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(screen.queryByRole('note')).toBeNull();
    open.unmount();
    renderRoster({ data: { state: 'ready', assignments: volunteerAssignments().filter((a) => a.status !== 'needs-response') } });
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(screen.queryByRole('note')).toBeNull();
    expect(window.localStorage.getItem(HINT_STORAGE_KEY)).toBeNull();
  });

  it('shows the tip but moves nothing when every eligible row is offline', () => {
    renderRoster({ online: false });
    act(() => {
      jest.advanceTimersByTime(700);
    });
    expect(screen.getByRole('note')).toBeInTheDocument();
    expect(travelOver(3000).every((value) => value === 0)).toBe(true);
  });
});
