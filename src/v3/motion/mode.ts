/**
 * Motion modes (SPEC 14.2). One shared decision for every V3 surface.
 *
 * - expressive: the default, springs as tabled.
 * - calm: any workspace whose service is running by campus time, for every role, editing on or off.
 *   Spatial springs use damping ratio 1 (no overshoot) and no first-use hint plays.
 * - reduced: spatial motion is removed, effect fades are 100 ms linear, finger-following stays direct.
 */
export type MotionMode = 'expressive' | 'calm' | 'reduced';

/** The account sheet setting: Follow system, Expressive, Reduced. */
export type MotionPreference = 'system' | 'expressive' | 'reduced';

export interface MotionModeInput {
  preference?: MotionPreference;
  /** The system "reduce motion" setting (prefers-reduced-motion: reduce). */
  systemReduced: boolean;
  /** The open workspace's service is running by campus time. */
  serviceRunning: boolean;
}

/**
 * Reduced wins over calm. An explicit Expressive pick ignores the system setting for the spring
 * tokens (as the stamped prototype does) but a running service is still calm.
 */
export function resolveMotionMode({ preference, systemReduced, serviceRunning }: MotionModeInput): MotionMode {
  // A missing, null or unknown stored value follows the system rather than ignoring it.
  const pick = preference === 'expressive' || preference === 'reduced' ? preference : 'system';
  if (pick === 'reduced' || (pick === 'system' && systemReduced)) return 'reduced';
  return serviceRunning ? 'calm' : 'expressive';
}
