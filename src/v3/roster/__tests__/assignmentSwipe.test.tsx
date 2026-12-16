/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { installAnimate, setMotionMode, setViewport } from '@/v3/ui/__fixtures__/animateHarness';
import type { RespondToAssignmentResult } from '@/lib/v3/roster/rosterModel';
import { HomeScreen } from '@/v3/home/HomeScreen';
import { FIXTURE_TODAY, plannerAssignments, volunteerAssignments } from '../fixtureData';
import { RosterScreen, type RosterScreenProps } from '../RosterScreen';
import { HAPTIC } from '../haptics';
import { boxOf, dragTo, LOCK_AT, measureRows, pointer, rowFor, slideOf, touch, trackOf, travelOf } from '../__fixtures__/swipeHarness';

const YOUTH = 'Favor Youth Night · 7:00 PM';
const XMAS = 'Christmas Eve Candlelight Service · 6:00 PM';
const TODAYS = 'Sunday Service · 9:00 AM';

type Call = { input: Parameters<RosterScreenProps['respond']>[0]; resolve: (r: RespondToAssignmentResult) => void };

function renderRoster(props: Partial<RosterScreenProps> = {}) {
  const calls: Call[] = [];
  const respond = jest.fn(
    (input: Parameters<RosterScreenProps['respond']>[0]) =>
      new Promise<RespondToAssignmentResult>((resolve) => {
        calls.push({ input, resolve });
      }),
  );
  render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={{ state: 'ready', assignments: volunteerAssignments() }}
      respond={respond}
      online
      {...props}
    />,
  );
  return { respond, calls };
}

const confirmed: RespondToAssignmentResult = { success: true, status: 'confirmed', declineReasonId: null };

let restoreWidth: () => void;
let vibrate: jest.Mock;
beforeEach(() => {
  restoreWidth = measureRows();
  setViewport(390);
  setMotionMode('reduced');
  vibrate = jest.fn();
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  window.localStorage.setItem('rs-motion-hints', '{"assignments":true}');
});
afterEach(() => {
  restoreWidth();
  setMotionMode(undefined);
  delete (navigator as { vibrate?: unknown }).vibrate;
  window.localStorage.clear();
});

describe('which rows swipe (SPEC 14.7)', () => {
  it('only a personal assignment that needs a response, and not one that is sending', () => {
    renderRoster({ initial: { ui: { 103: { phase: 'sending', response: 'accept', reasonValueId: null } } } });
    expect(trackOf(rowFor(YOUTH), 'accept')).not.toBeNull();
    expect(trackOf(rowFor(XMAS), 'decline')).not.toBeNull();
    expect(slideOf(rowFor(YOUTH))).toHaveAttribute('data-swipe', 'true');
    // Confirmed, declined and sending rows do not move.
    for (const li of [rowFor(TODAYS), rowFor(TODAYS, 1), rowFor('Sunday Service · 11:00 AM')]) {
      expect(trackOf(li, 'accept')).toBeNull();
      expect(slideOf(li)).not.toHaveAttribute('data-swipe');
    }
    const confirmedRow = rowFor(TODAYS);
    dragTo(slideOf(confirmedRow), 20, 200).up(900);
    expect(travelOf(confirmedRow)).toBe(0);
  });

  it('the hidden actions are inert and out of the accessibility tree until the row is open', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    expect(trackOf(li, 'accept')).toHaveAttribute('inert');
    expect(trackOf(li, 'accept')).toHaveAttribute('aria-hidden', 'true');
    expect(within(li).queryByRole('button', { name: /^Accept Favor Youth Night/ })).toBeNull();
    dragTo(slideOf(li), 20, 70).up(900);
    expect(trackOf(li, 'accept')).not.toHaveAttribute('inert');
    expect(within(li).getByRole('button', { name: 'Accept Favor Youth Night, Friday 18 December' })).toBeInTheDocument();
    // The decline side stays hidden.
    expect(trackOf(li, 'decline')).toHaveAttribute('inert');
  });
});

describe('swipe right to accept', () => {
  it('follows the finger exactly once the swipe has locked', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    const finger = touch(slideOf(li), 20);
    finger.move(25, 50); // 5 px: still pending, the page may scroll
    expect(travelOf(li)).toBe(0);
    finger.move(45, 100); // 25 px sideways: locked, and the row picks up under the finger here
    expect(travelOf(li)).toBe(0);
    finger.move(95, 150);
    expect(travelOf(li)).toBe(50);
    expect(boxOf(li).dataset.dir).toBe('accept');
    expect(boxOf(li)).toHaveStyle('--asg-sw: 50px');
  });

  it('a mostly vertical drag is the page scrolling, not a swipe', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    const finger = touch(slideOf(li), 100, 200);
    finger.move(110, 50, 230);
    finger.move(160, 100, 260);
    finger.up(150);
    expect(travelOf(li)).toBe(0);
    expect(boxOf(li).dataset.dir).toBeUndefined();
  });

  it('released past 45% of the 104 px action it stays open on Accept; short of it, it closes', () => {
    renderRoster();
    const short = rowFor(YOUTH);
    dragTo(slideOf(short), 20, 40).up(900);
    expect(travelOf(short)).toBe(0);

    const long = rowFor(YOUTH);
    dragTo(slideOf(long), 20, 60).up(900);
    expect(travelOf(long)).toBe(104);
    expect(boxOf(long).dataset.armed).toBeUndefined();
    // Opening sends nothing.
  });

  it('past half the row (at least 150 px) it arms: "Release to accept", and moving back disarms', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    const accept = trackOf(li, 'accept') as HTMLElement;
    expect(accept).toHaveTextContent('Accept');
    const at = (travel: number) => 20 + LOCK_AT + travel;
    const finger = dragTo(slideOf(li), 20, 190);
    expect(boxOf(li).dataset.armed).toBeUndefined(); // half of 390 is 195
    finger.move(at(196), 1500);
    expect(boxOf(li).dataset.armed).toBe('accept');
    expect(accept).toHaveTextContent('Release to accept');
    finger.move(at(150), 1600);
    expect(boxOf(li).dataset.armed).toBeUndefined();
    expect(accept).toHaveTextContent('Accept');
    finger.up(2600);
    expect(travelOf(li)).toBe(104);
  });

  it('on a narrow row the arm point is 150 px, not half the row', () => {
    restoreWidth();
    restoreWidth = measureRows(280);
    renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 149);
    expect(boxOf(li).dataset.armed).toBeUndefined();
    dragTo(slideOf(rowFor(XMAS)), 20, 150).cancel(3000);
  });

  it('release past the arm point accepts at once: one request, no dialog, the row goes home and shows Sending', async () => {
    const { respond, calls } = renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 230).up(2600);
    expect(respond).toHaveBeenCalledTimes(1);
    expect(respond).toHaveBeenCalledWith({ attendanceId: 102, response: 'accept', reasonValueId: null });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(travelOf(li)).toBe(0);
    expect(within(li).getByText('Sending to Rock', { selector: '.v3-sending-long' })).toBeInTheDocument();
    // Confirmed only once Rock says so.
    expect(within(li).queryByText('Confirmed')).toBeNull();
    await act(async () => calls[0].resolve(confirmed));
    expect(within(li).getByText('Confirmed')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Accepted. Rock confirmed your response.');
  });

  it('a fast flick over a short distance accepts; a slow short drag does not', () => {
    const { respond } = renderRoster();
    const li = rowFor(YOUTH);
    const flick = touch(slideOf(li), 20);
    flick.move(40, 10);
    flick.move(100, 20);
    flick.move(130, 30); // 90 px of row travel in about 30 ms
    flick.up(35);
    expect(respond).toHaveBeenCalledTimes(1);

    const other = rowFor(XMAS);
    const slow = touch(slideOf(other), 20);
    slow.move(40, 100);
    slow.move(130, 400);
    slow.up(1200);
    expect(respond).toHaveBeenCalledTimes(1);
  });

  it('a cancelled gesture (the browser took the touch) never accepts', () => {
    const { respond } = renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 230).cancel(2600);
    expect(respond).not.toHaveBeenCalled();
    expect(travelOf(li)).toBe(0);
  });

  it('the revealed Accept button accepts, and the row closes', () => {
    const { respond } = renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 70).up(900);
    fireEvent.click(within(li).getByRole('button', { name: /^Accept Favor Youth Night/ }));
    expect(respond).toHaveBeenCalledWith({ attendanceId: 102, response: 'accept', reasonValueId: null });
    expect(travelOf(li)).toBe(0);
  });

  it('the visible Accept button still accepts', () => {
    const { respond } = renderRoster();
    fireEvent.click(within(rowFor(YOUTH)).getByRole('button', { name: 'Accept' }));
    expect(respond).toHaveBeenCalledTimes(1);
  });
});

describe('swipe left to decline', () => {
  it('a full swipe past the arm point only opens the confirmation: it never declines', () => {
    const { respond } = renderRoster();
    const li = rowFor(XMAS);
    dragTo(slideOf(li), 360, -230).up(2600);
    expect(respond).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Decline this assignment?' })).toBeInTheDocument();
    expect(travelOf(li)).toBe(0);
  });

  it('shows Decline at 104 px and reads "Release to decline" when armed', () => {
    renderRoster();
    const li = rowFor(XMAS);
    const finger = dragTo(slideOf(li), 360, -90);
    expect(boxOf(li).dataset.dir).toBe('decline');
    expect(trackOf(li, 'decline')).toHaveTextContent('Decline');
    finger.move(360 - LOCK_AT - 230, 1500);
    expect(trackOf(li, 'decline')).toHaveTextContent('Release to decline');
    finger.move(360 - LOCK_AT - 100, 1600);
    finger.up(2600);
    expect(travelOf(li)).toBe(-104);
  });

  it('the revealed Decline button opens the confirmation', () => {
    const { respond } = renderRoster();
    const li = rowFor(XMAS);
    dragTo(slideOf(li), 360, -70).up(900);
    fireEvent.click(within(li).getByRole('button', { name: 'Decline Christmas Eve Candlelight Service, Thursday 24 December' }));
    expect(screen.getByRole('dialog', { name: 'Decline this assignment?' })).toBeInTheDocument();
    expect(respond).not.toHaveBeenCalled();
  });

  it('every way out of the confirmation leaves the assignment unchanged', () => {
    const { respond } = renderRoster();
    const li = rowFor(XMAS);
    const open = () => {
      dragTo(slideOf(li), 360, -230).up(2600);
      return screen.getByRole('dialog', { name: 'Decline this assignment?' });
    };
    let dialog = open();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep assignment' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    dialog = open();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    open();
    fireEvent.click(document.querySelector('.v3-scrim') as Element);
    expect(screen.queryByRole('dialog')).toBeNull();
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(respond).not.toHaveBeenCalled();
    expect(within(li).getByText('Needs response')).toBeInTheDocument();
  });
});

describe('offline (SPEC 14.7)', () => {
  it('resists at 18% of the finger and 28 px at most, shows Offline in grey and sends nothing', () => {
    const { respond } = renderRoster({ online: false });
    const li = rowFor(YOUTH);
    const finger = touch(slideOf(li), 20);
    finger.move(60, 50); // locks here
    finger.move(110, 100);
    expect(travelOf(li)).toBeCloseTo(9); // 18% of the 50 px since the lock
    finger.move(320, 200);
    expect(travelOf(li)).toBe(28);
    expect(trackOf(li, 'accept')).toHaveTextContent('Offline');
    expect(within(trackOf(li, 'accept') as HTMLElement).queryByRole('button')).toBeNull();
    expect(boxOf(li).dataset.armed).toBeUndefined();
    finger.up(300);
    expect(travelOf(li)).toBe(0);
    expect(respond).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the visible buttons, disabled', () => {
    renderRoster({ online: false });
    expect(within(rowFor(YOUTH)).getByRole('button', { name: 'Accept' })).toBeDisabled();
    expect(within(rowFor(YOUTH)).getByRole('button', { name: 'Decline' })).toBeDisabled();
  });
});

describe('who can swipe', () => {
  it('a mouse swipes only below 900 px wide, a finger always', () => {
    const { respond } = renderRoster();
    const li = rowFor(YOUTH);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    const mouse = touch(slideOf(li), 20, 100, { pointerType: 'mouse' });
    mouse.move(60, 100);
    mouse.move(200, 200);
    mouse.up(300);
    expect(travelOf(li)).toBe(0);
    const finger = touch(slideOf(li), 20, 100, { pointerType: 'touch' });
    finger.move(60, 100);
    finger.move(100, 200);
    expect(travelOf(li)).toBeGreaterThan(0);
    finger.cancel(300);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const narrowMouse = touch(slideOf(li), 20, 100, { pointerType: 'mouse' });
    narrowMouse.move(60, 100);
    narrowMouse.move(100, 200);
    expect(travelOf(li)).toBeGreaterThan(0);
    narrowMouse.cancel(300);
    expect(respond).not.toHaveBeenCalled();
  });

  it('Home swipes the Needs your response rows, and the next assignment card does not swipe', () => {
    const calls: unknown[] = [];
    render(
      <HomeScreen
        today={FIXTURE_TODAY}
        campusName="Manila"
        canPlan={false}
        roster={{ state: 'ready', assignments: volunteerAssignments() }}
        respond={jest.fn((input) => {
          calls.push(input);
          return new Promise<RespondToAssignmentResult>(() => undefined);
        })}
        services={{ state: 'ready', items: [] }}
        changes={{ state: 'ready', items: [] }}
        online
      />,
    );
    const card = screen.getByRole('article', { name: 'Your next assignment' });
    expect(card.querySelector('.v3-asg-sw, .v3-asg-slide, .v3-asg-trk')).toBeNull();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 230).up(2600);
    expect(calls).toEqual([{ attendanceId: 102, response: 'accept', reasonValueId: null }]);
  });

  it('a planner who serves swipes too', () => {
    render(
      <HomeScreen
        today={FIXTURE_TODAY}
        campusName="Manila"
        canPlan
        roster={{ state: 'ready', assignments: plannerAssignments() }}
        respond={jest.fn()}
        services={{ state: 'ready', items: [] }}
        changes={{ state: 'ready', items: [] }}
        online
      />,
    );
    expect(document.querySelectorAll('.v3-asg-trk-l').length).toBeGreaterThan(0);
  });
});

describe('one open row, and how it closes (SPEC 14.4 rules apply)', () => {
  it('a touch on another row first closes the open one, and only then can that row be swiped', () => {
    renderRoster();
    const first = rowFor(YOUTH);
    const second = rowFor(XMAS);
    dragTo(slideOf(first), 20, 70).up(900);
    expect(travelOf(first)).toBe(104);
    dragTo(slideOf(second), 20, 70).up(900);
    expect(travelOf(first)).toBe(0);
    expect(travelOf(second)).toBe(0);
    dragTo(slideOf(second), 20, 70).up(900);
    expect(travelOf(second)).toBe(104);
  });

  it('Escape closes it', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 70).up(900);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(travelOf(li)).toBe(0);
    expect(trackOf(li, 'accept')).toHaveAttribute('inert');
  });

  it('the first tap elsewhere only closes it: the tap does nothing else', () => {
    const { respond } = renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 70).up(900);
    const other = within(rowFor(XMAS)).getByRole('button', { name: 'Accept' });
    pointer(other, 'pointerdown', 50, 400, 1000);
    expect(travelOf(li)).toBe(0);
    fireEvent.click(other);
    expect(respond).not.toHaveBeenCalled();
    // The next tap works.
    fireEvent.click(other);
    expect(respond).toHaveBeenCalledTimes(1);
  });

  it('tapping the open row closes it without opening its detail', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 70).up(900);
    const button = li.querySelector('.v3-asg-row') as HTMLElement;
    pointer(button, 'pointerdown', 150, 100, 1000);
    fireEvent.click(button);
    expect(travelOf(li)).toBe(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('scrolling the page more than 12 px closes it, less does not', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 70).up(900);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 12 });
    fireEvent.scroll(window);
    expect(travelOf(li)).toBe(104);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 13 });
    fireEvent.scroll(window);
    expect(travelOf(li)).toBe(0);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('a click that ends a swipe is not a tap on the row', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    dragTo(slideOf(li), 20, 30).up(900); // short of 45%: closes
    fireEvent.click(li.querySelector('.v3-asg-row') as Element);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('nothing re-renders under a finger (SPEC 14.2)', () => {
  it("Rock's answer for another row waits while a finger is on a row, then applies", async () => {
    const { calls } = renderRoster();
    fireEvent.click(within(rowFor(XMAS)).getByRole('button', { name: 'Accept' }));
    const li = rowFor(YOUTH);
    const finger = dragTo(slideOf(li), 20, 60);
    await act(async () => calls[0].resolve(confirmed));
    expect(within(rowFor(XMAS)).queryByText('Confirmed')).toBeNull();
    expect(within(rowFor(XMAS)).getByText(/Sending/, { selector: '.v3-sending-long' })).toBeInTheDocument();
    finger.up(900);
    // The row is now open: still holding.
    expect(within(rowFor(XMAS)).queryByText('Confirmed')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(within(rowFor(XMAS)).getByText('Confirmed')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Accepted. Rock confirmed your response.');
  });
});

describe('touch feedback (SPEC 14.12)', () => {
  beforeEach(() => setMotionMode('expressive'));

  it('arms with 12 ms, disarms with 4 ms, commits with 8, a pause, 14', () => {
    renderRoster();
    const li = rowFor(YOUTH);
    const finger = dragTo(slideOf(li), 20, 190);
    expect(vibrate).not.toHaveBeenCalled();
    finger.move(240, 1500);
    expect(vibrate).toHaveBeenLastCalledWith(HAPTIC.arm);
    finger.move(170, 1600);
    expect(vibrate).toHaveBeenLastCalledWith(HAPTIC.disarm);
    finger.move(240, 1700);
    vibrate.mockClear();
    finger.up(1800);
    expect(vibrate).toHaveBeenCalledWith([8, 40, 14]);
  });

  it('a released decline gives 8 ms', () => {
    renderRoster();
    dragTo(slideOf(rowFor(XMAS)), 360, -230).up(2600);
    expect(vibrate).toHaveBeenLastCalledWith(8);
  });

  it('none in reduced motion', () => {
    setMotionMode('reduced');
    renderRoster();
    dragTo(slideOf(rowFor(YOUTH)), 20, 230).up(2600);
    expect(vibrate).not.toHaveBeenCalled();
  });
});

describe('the closing spring never overshoots (SPEC 14.7)', () => {
  it('a row going home from an armed release stays on its own side of rest', () => {
    jest.useFakeTimers();
    try {
      setMotionMode('expressive');
      renderRoster();
      const li = rowFor(YOUTH);
      const seen: number[] = [];
      const finger = dragTo(slideOf(li), 20, 230);
      finger.up(2600);
      for (let i = 0; i < 40; i += 1) {
        act(() => {
          jest.advanceTimersByTime(16);
        });
        seen.push(travelOf(li));
      }
      expect(seen.some((value) => value > 0)).toBe(true);
      expect(Math.min(...seen)).toBeGreaterThanOrEqual(0);
      expect(seen[seen.length - 1]).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('the confirmed check springs in', () => {
  it('animates the check when Rock confirms, not for a row that was already confirmed', async () => {
    setMotionMode('expressive');
    const harness = installAnimate();
    try {
      const { calls } = renderRoster();
      expect(harness.played.filter((p) => p.el.closest('li') && p.keyframes.some((k) => 'scale' in k))).toHaveLength(0);
      fireEvent.click(within(rowFor(YOUTH)).getByRole('button', { name: 'Accept' }));
      await act(async () => calls[0].resolve(confirmed));
      const springs = harness.played.filter((p) => p.el.closest('li') !== null && p.keyframes.some((k) => 'scale' in k));
      expect(springs).toHaveLength(1);
      expect(springs[0].el.closest('li')).toBe(rowFor(YOUTH));
      expect(springs[0].keyframes).toEqual([{ scale: 0.7 }, { scale: 1 }]);
    } finally {
      harness.restore();
    }
  });
});

describe('a pinned pose offline (F15)', () => {
  it('is drawn at the same 28 px cap a finger meets, in either direction', () => {
    renderRoster({ online: false, initial: { pose: { 102: 150, 104: -150 } } });
    expect(travelOf(rowFor(YOUTH))).toBe(28);
    expect(travelOf(rowFor(XMAS))).toBe(-28);
  });
});
