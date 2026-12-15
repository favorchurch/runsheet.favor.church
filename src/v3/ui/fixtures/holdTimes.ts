import { POPOVER_FADE_MS } from '../uiMotion';

/**
 * Where each still is held: a sheet part way up, a popover at the end of its 90 ms fade. The fade
 * is linear, so any earlier and the surface is see-through and the timeline reads through its labels;
 * the scale-in (94% to 100%) is still finishing here.
 */
export const SHEET_RISING_MS = 110;
export const POPOVER_OPENING_MS = POPOVER_FADE_MS;
