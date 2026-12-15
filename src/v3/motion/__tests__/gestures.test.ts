import {
  actionStretch,
  armThreshold,
  assignmentArmed,
  assignmentOffset,
  assignmentRelease,
  lockDirection,
  releaseDecision,
  swipeOffset,
  withinLongPressSlop,
} from '../gestures';

describe('direction lock (SPEC 14.4)', () => {
  it('waits until 10 px of sideways travel', () => {
    expect(lockDirection(0, 0)).toBe('pending');
    expect(lockDirection(10, 0)).toBe('pending');
    expect(lockDirection(11, 0)).toBe('swipe');
    expect(lockDirection(-11, 0)).toBe('swipe');
  });

  it('is a swipe only when sideways travel is more than 1.2 times the vertical travel', () => {
    expect(lockDirection(24, 20)).toBe('scroll');
    expect(lockDirection(25, 20)).toBe('swipe');
  });

  it('scrolls the page when vertical travel wins', () => {
    expect(lockDirection(3, 14)).toBe('scroll');
    expect(lockDirection(-5, -40)).toBe('scroll');
    expect(lockDirection(12, 11)).toBe('scroll');
  });

  it('stays pending while neither axis has travelled 10 px', () => {
    expect(lockDirection(8, 8)).toBe('pending');
    expect(lockDirection(-9, 2)).toBe('pending');
  });

  it('never starts a swipe on a text field', () => {
    expect(lockDirection(80, 0, true)).toBe('scroll');
  });
});

describe('swipe travel (SPEC 14.4)', () => {
  it('follows the finger exactly up to the action width', () => {
    expect(swipeOffset(0, 88)).toBe(0);
    expect(swipeOffset(40, 88)).toBe(40);
    expect(swipeOffset(88, 88)).toBe(88);
  });

  it('travels 22% of the finger past the action width', () => {
    expect(swipeOffset(188, 88)).toBeCloseTo(88 + 100 * 0.22);
    expect(actionStretch(swipeOffset(188, 88), 88)).toBeCloseTo(22);
    expect(actionStretch(40, 88)).toBe(0);
  });

  it('does not go negative against the opening direction', () => {
    expect(swipeOffset(-30, 88)).toBe(0);
  });
});

describe('release decision (SPEC 14.4: 45% / 250 px/s / 350 px/s)', () => {
  const width = 80;
  const past = width * 0.45 + 1;

  it('opens when past 45% and still, or moving back slower than 250 px/s', () => {
    expect(releaseDecision({ offset: past, velocity: 0, actionWidth: width })).toBe('open');
    expect(releaseDecision({ offset: past, velocity: -249, actionWidth: width })).toBe('open');
  });

  it('closes when past 45% but moving back at 250 px/s or faster', () => {
    expect(releaseDecision({ offset: past, velocity: -250, actionWidth: width })).toBe('close');
    expect(releaseDecision({ offset: width, velocity: -900, actionWidth: width })).toBe('close');
  });

  it('closes at or short of 45% unless flicked open', () => {
    expect(releaseDecision({ offset: width * 0.45, velocity: 0, actionWidth: width })).toBe('close');
    expect(releaseDecision({ offset: 10, velocity: 350, actionWidth: width })).toBe('close');
    expect(releaseDecision({ offset: 10, velocity: 351, actionWidth: width })).toBe('open');
  });

  it('does not open a row that is not pulled open at all', () => {
    expect(releaseDecision({ offset: 0, velocity: 2000, actionWidth: width })).toBe('close');
  });

  it('scales the 45% line with each action width', () => {
    expect(releaseDecision({ offset: 41, velocity: 0, actionWidth: 88 })).toBe('open');
    expect(releaseDecision({ offset: 39, velocity: 0, actionWidth: 88 })).toBe('close');
  });
});

describe('assignment gestures (SPEC 14.7)', () => {
  it('arms at half the row width, at least 150 px', () => {
    expect(armThreshold(400)).toBe(200);
    expect(armThreshold(280)).toBe(150);
    expect(assignmentArmed(199, 400)).toBeNull();
    expect(assignmentArmed(200, 400)).toBe('accept');
    expect(assignmentArmed(-200, 400)).toBe('decline');
  });

  it('clamps travel to the row and resists offline at 18% up to 28 px', () => {
    expect(assignmentOffset(500, 400, false)).toBe(400);
    expect(assignmentOffset(-120, 400, false)).toBe(-120);
    expect(assignmentOffset(100, 400, true)).toBeCloseTo(18);
    expect(assignmentOffset(900, 400, true)).toBe(28);
    expect(assignmentOffset(-900, 400, true)).toBe(-28);
  });

  it('accepts at once when released armed or flicked, with no dialog', () => {
    expect(assignmentRelease(220, 0, 400, false)).toBe('accept');
    expect(assignmentRelease(100, 901, 400, false)).toBe('accept');
    expect(assignmentRelease(80, 901, 400, false)).toBe('open-accept');
  });

  it('only opens the decline confirmation, never declines', () => {
    expect(assignmentRelease(-220, 0, 400, false)).toBe('decline-confirm');
    expect(assignmentRelease(-100, -901, 400, false)).toBe('decline-confirm');
  });

  it('leaves the action open past 45% of 104 px and closes short of it', () => {
    expect(assignmentRelease(48, 0, 400, false)).toBe('open-accept');
    expect(assignmentRelease(46, 0, 400, false)).toBe('close');
    expect(assignmentRelease(-48, 0, 400, false)).toBe('open-decline');
    expect(assignmentRelease(-46, 0, 400, false)).toBe('close');
  });

  it('never acts when offline', () => {
    expect(assignmentRelease(28, 5000, 400, true)).toBe('close');
    expect(assignmentRelease(-28, -5000, 400, true)).toBe('close');
  });
});

describe('long press slop (SPEC 14.5)', () => {
  it('holds within 8 px of where the finger landed', () => {
    expect(withinLongPressSlop(0, 0)).toBe(true);
    expect(withinLongPressSlop(8, 0)).toBe(true);
    expect(withinLongPressSlop(6, 6)).toBe(false);
    expect(withinLongPressSlop(0, -9)).toBe(false);
  });
});
