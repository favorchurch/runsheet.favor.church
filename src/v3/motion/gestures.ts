/**
 * Pure gesture decisions (SPEC 14.4, 14.5, 14.7). No DOM here: components feed in pointer
 * measurements and act on the answer. "Opening direction" values are positive when the row is
 * being pulled further open, so one function serves swipe right (Edit) and swipe left (Duplicate, Delete).
 */

/** Direction lock: a swipe starts after this much sideways travel... */
export const LOCK_DISTANCE = 10;
/** ...where sideways movement is more than this times the vertical movement. */
export const LOCK_RATIO = 1.2;
/** Past the action width the row travels at this share of the finger. */
export const OVERPULL_RATIO = 0.22;
/** A row opens when released past this share of the action width... */
export const OPEN_FRACTION = 0.45;
/** ...unless it is moving back faster than this (px/s)... */
export const CLOSE_SPEED = 250;
/** ...or when flicked open faster than this (px/s), even short of the fraction. */
export const FLICK_SPEED = 350;

/** Assignment rows (14.7). */
export const ACCEPT_WIDTH = 104;
export const DECLINE_WIDTH = 104;
export const ARM_FRACTION = 0.5;
export const ARM_MIN_TRAVEL = 150;
/** An assignment flick arms the row when faster than this and past ARM_FLICK_MIN_TRAVEL. */
export const ARM_FLICK_SPEED = 900;
export const ARM_FLICK_MIN_TRAVEL = 80;
/** Offline rows resist: 18% of the finger, 28 px at most. */
export const OFFLINE_RESISTANCE = 0.18;
export const OFFLINE_MAX_TRAVEL = 28;

/** Activity rows (14.4): Edit on the right swipe, Duplicate and Delete on the left. */
export const EDIT_WIDTH = 88;
export const DUPLICATE_WIDTH = 80;
export const DELETE_WIDTH = 80;

/** Long press to reorder (14.5): 450 ms within 8 px, the row presses in from 140 ms. */
export const LONG_PRESS_MS = 450;
export const LONG_PRESS_SLOP = 8;
export const PRESS_IN_MS = 140;
/** The row presses in to this scale during the hold. */
export const PRESS_SCALE = 0.985;
/** Scrolling more than this closes an open row. */
export const SCROLL_CLOSE_DISTANCE = 12;

/** A release with no time between the last move and the lift measures 0/0: read it as not moving. */
const finiteOrZero = (value: number) => (Number.isFinite(value) ? value : 0);

export type LockResult = 'pending' | 'swipe' | 'scroll';

/**
 * Classify a pointer's travel from its start. Until 10 px of sideways travel the gesture is
 * pending. It is a swipe only when sideways movement exceeds 1.2 times the vertical movement,
 * otherwise the page scrolls. A swipe cannot start on a text field: pass startsOnTextField.
 */
export function lockDirection(dx: number, dy: number, startsOnTextField = false): LockResult {
  if (startsOnTextField) return 'scroll';
  const across = Math.abs(dx);
  const down = Math.abs(dy);
  if (across > LOCK_DISTANCE && across > down * LOCK_RATIO) return 'swipe';
  // Vertical travel past the distance settles it as a scroll without waiting for the sideways rule.
  if (down > LOCK_DISTANCE && across <= down * LOCK_RATIO) return 'scroll';
  return 'pending';
}

/**
 * Where the row is drawn for a finger travel. It follows the finger exactly up to the action
 * width and then at 22% of the finger travel. Values are in the opening direction (>= 0).
 */
export function swipeOffset(travel: number, actionWidth: number): number {
  if (travel <= 0) return 0;
  return travel <= actionWidth ? travel : actionWidth + (travel - actionWidth) * OVERPULL_RATIO;
}

/** How far the action buttons stretch past their width while the row is over-pulled. */
export function actionStretch(offset: number, actionWidth: number): number {
  return Math.max(0, offset - actionWidth);
}

export interface ReleaseInput {
  /** How far the row is open, in the opening direction. */
  offset: number;
  /** Release velocity in px/s, positive when still opening, negative when moving back. */
  velocity: number;
  actionWidth: number;
}

/**
 * Release rule for an activity row: stays open when past 45% of the action width and not moving
 * back faster than 250 px/s (exactly 250 still opens), or when flicked open faster than 350 px/s.
 * Otherwise closes. A non-finite velocity counts as still.
 * A full swipe never runs an action: this only decides open or closed.
 */
export function releaseDecision({ offset, velocity, actionWidth }: ReleaseInput): 'open' | 'close' {
  if (!(offset > 0)) return 'close';
  const v = finiteOrZero(velocity);
  const past = offset > actionWidth * OPEN_FRACTION;
  return (past && v >= -CLOSE_SPEED) || v > FLICK_SPEED ? 'open' : 'close';
}

/** The travel that arms an assignment row: half the row width, at least 150 px. */
export function armThreshold(rowWidth: number): number {
  return Math.max(ARM_MIN_TRAVEL, rowWidth * ARM_FRACTION);
}

/** Assignment row travel: clamped to the row, or resisting when offline (18%, 28 px at most). */
export function assignmentOffset(travel: number, rowWidth: number, offline: boolean): number {
  if (offline) return Math.max(-OFFLINE_MAX_TRAVEL, Math.min(OFFLINE_MAX_TRAVEL, travel * OFFLINE_RESISTANCE));
  return Math.max(-rowWidth, Math.min(rowWidth, travel));
}

/** Is an assignment row armed at this offset (signed: right accepts, left declines)? */
export function assignmentArmed(offset: number, rowWidth: number): 'accept' | 'decline' | null {
  const threshold = armThreshold(rowWidth);
  if (offset >= threshold) return 'accept';
  if (offset <= -threshold) return 'decline';
  return null;
}

export type AssignmentRelease = 'accept' | 'decline-confirm' | 'open-accept' | 'open-decline' | 'close';

/**
 * Release of an assignment row, signed offset and velocity (right positive). Past the arm
 * threshold, or a fast flick, accepts at once (no dialog) on the right. On the left it only
 * opens the decline confirmation: a swipe never declines. Short of that it follows the same
 * 45% rule as activity rows to stay open on its 104 px action. Offline rows never act.
 */
export function assignmentRelease(offset: number, velocity: number, rowWidth: number, offline: boolean): AssignmentRelease {
  if (offline) return 'close';
  const v = finiteOrZero(velocity);
  const armed = assignmentArmed(offset, rowWidth);
  if (armed === 'accept' || (v > ARM_FLICK_SPEED && offset > ARM_FLICK_MIN_TRAVEL)) return 'accept';
  if (armed === 'decline' || (v < -ARM_FLICK_SPEED && offset < -ARM_FLICK_MIN_TRAVEL)) return 'decline-confirm';
  if (offset > 0) return releaseDecision({ offset, velocity: v, actionWidth: ACCEPT_WIDTH }) === 'open' ? 'open-accept' : 'close';
  if (offset < 0) {
    return releaseDecision({ offset: -offset, velocity: -v, actionWidth: DECLINE_WIDTH }) === 'open' ? 'open-decline' : 'close';
  }
  return 'close';
}

/** A long press is still a press while the finger stays within 8 px of where it landed. */
export function withinLongPressSlop(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) <= LONG_PRESS_SLOP;
}
