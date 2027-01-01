import type { ServicePlan } from './types';

/** How old the names on a runsheet may be when it is opened (issue 644). */
export const ROSTER_MAX_AGE_SECONDS = 30;

type Aged = Pick<ServicePlan, 'rosterAgeMs'>;

/** When this device got each plan, by its own clock. */
const received = new WeakMap<object, number>();

/** For a plan that came before it is shown: `at` is when it was asked for (epoch ms). The first time given stays. */
export function noteReceived(plan: object, at: number): void {
  if (!received.has(plan)) received.set(plan, at);
}

/**
 * When Rock was read for the names of this plan, by this device's clock (epoch ms). The server gives an age, not
 * a time, so a device whose clock is wrong gets it right too. Null when the names have no age. A plan nobody noted
 * counts as received now; the same plan opened again keeps that first time.
 */
export function rosterReadAt(plan: Aged): number | null {
  if (plan.rosterAgeMs === undefined) return null;
  noteReceived(plan, Date.now());
  return received.get(plan)! - plan.rosterAgeMs;
}

export function isRosterOld(readAt: number): boolean {
  return Date.now() - readAt > ROSTER_MAX_AGE_SECONDS * 1000;
}
