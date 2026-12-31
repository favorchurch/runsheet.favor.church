/**
 * Zoom for Bulk edit (issue 351, Z1 to Z6): the numbers of it, apart from the page. The table scales from the
 * whole table fitting the screen up to this much, and no further.
 */
export const MAX_SCALE = 2;
/** A table never goes smaller than this, however many columns it has. */
const FLOOR_SCALE = 0.05;
/** Within this of 100% the table is at 100%: the pill never reads "100%" while showing. */
const SNAP = 0.005;
/** One notch of a mouse wheel can be a hundred pixels: a step is never more than this, a trackpad pinch is far below it. */
export const WHEEL_CAP = 25;
const WHEEL_LINE = 16;
/** How fast the wheel zooms: a pixel of wheel is this much of an e-fold. */
export const WHEEL_RATE = 0.01;
/** The scale that fits the whole table across the screen: 1 when it already does. */
export function fitScale(viewWidth: number, tableWidth: number): number {
  if (!(viewWidth > 0) || !(tableWidth > 0)) return 1;
  return Math.max(FLOOR_SCALE, Math.min(1, viewWidth / tableWidth));
}

export function snapScale(scale: number): number {
  return Math.abs(scale - 1) < SNAP ? 1 : scale;
}

/** A requested scale held between the fit and the top: what Z1 allows. */
export function clampScale(scale: number, fit: number): number {
  if (!Number.isFinite(scale)) return 1;
  // Whole millionths: steps that add up to 2 land on 2, not a hair under it.
  return snapScale(Math.round(Math.min(MAX_SCALE, Math.max(Math.min(1, fit), scale)) * 1e6) / 1e6);
}

/** The scale a Ctrl+scroll step, or a trackpad pinch (which browsers send as one), asks for. */
export function wheelScale(scale: number, deltaY: number, deltaMode = 0): number {
  const pixels = deltaMode === 1 ? deltaY * WHEEL_LINE : deltaY;
  const step = Math.max(-WHEEL_CAP, Math.min(WHEEL_CAP, pixels));
  return scale * Math.exp(-step * WHEEL_RATE);
}

/** The scale two fingers ask for: the scale when they went down, times how far apart they are now over then. */
export function pinchScale(startScale: number, startGap: number, gap: number): number {
  return startGap > 0 ? (startScale * gap) / startGap : startScale;
}

/**
 * Where a scroll position goes so the point under the pointer stays under it while the scale changes. What comes before
 * the table in the scroll does not scale (issue 520): it is `above` high before the change and `aboveNow` after it.
 */
export function scrollAfterZoom(scroll: number, pointer: number, before: number, after: number, above = 0, aboveNow = above): number {
  return ((scroll + pointer - above) * after) / before - pointer + aboveNow;
}

/** "Pin Activity" shows once the pin is off and Activity has scrolled fully out of view, not a sliver of it left (C21). */
export function activityAway(pinned: boolean, scrollLeft: number, activityWidth: number): boolean {
  return !pinned && scrollLeft >= activityWidth;
}

export const percent = (scale: number): string => Math.round(scale * 100) + '%';
