/**
 * Geometry for the editor as the same object (SPEC 14.6). Pure functions: the hook that plays the
 * motion is useEditorMorph, the gallery poses (MG-32, MG-34) use poseFrame.
 */

export type EditorLayout = 'phone' | 'panel' | 'column';

/** Under 600 the editor is full screen, 600 to 1179 a right panel, 1180 and up the context column's place. */
export const PANEL_MIN_WIDTH = 600;
export const COLUMN_MIN_WIDTH = 1180;
export const layoutFor = (width: number): EditorLayout => (width < PANEL_MIN_WIDTH ? 'phone' : width < COLUMN_MIN_WIDTH ? 'panel' : 'column');

/** The rounded clip that grows out of the row. */
export const MORPH_RADIUS_PX = 12;
/** The desktop editor rises this far as it fades in. */
export const RISE_PX = 12;
/** Content fade as the clip starts to grow, and as it collapses. */
export const GROW_FADE_MS = 70;
export const COLLAPSE_FADE_MS = 110;
/** A panel leaves a little past its own width so the shadow clears the edge. */
export const PANEL_EXIT_TRANSLATE = '105% 0';

export interface Box {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** A clip-path inset in px, with the corner radius. */
export interface Inset extends Box {
  radius: number;
}

export const FULL_INSET: Inset = { top: 0, right: 0, bottom: 0, left: 0, radius: 0 };

/** The clip that shows exactly `row` inside `box`. A row that sticks out of the box is clipped to it. */
export function insetFor(box: Box, row: Box): Inset {
  return {
    top: Math.max(0, row.top - box.top),
    right: Math.max(0, box.right - row.right),
    bottom: Math.max(0, box.bottom - row.bottom),
    left: Math.max(0, row.left - box.left),
    radius: MORPH_RADIUS_PX,
  };
}

const px = (value: number) => `${Math.round(value * 100) / 100}px`;

export function insetCss({ top, right, bottom, left, radius }: Inset): string {
  return `inset(${px(top)} ${px(right)} ${px(bottom)} ${px(left)} round ${px(radius)})`;
}

export const lerpInset = (from: Inset, to: Inset, t: number): Inset => ({
  top: from.top + (to.top - from.top) * t,
  right: from.right + (to.right - from.right) * t,
  bottom: from.bottom + (to.bottom - from.bottom) * t,
  left: from.left + (to.left - from.left) * t,
  radius: from.radius + (to.radius - from.radius) * t,
});

/** The morph only runs from a row that is on screen; otherwise the editor just fades. */
export const rowOnScreen = (row: Box, viewportHeight: number) => row.bottom > 0 && row.top < viewportHeight && row.bottom > row.top;

/** A frozen frame of the transition for the gallery (the real one is animated). */
export interface MorphPose {
  kind: 'grow' | 'collapse';
  /** How far the clip, slide or rise has gone, 0 to 1. */
  progress: number;
  /** Content opacity in the frame. */
  opacity: number;
}

export interface PoseFrame {
  clipPath?: string;
  translate?: string;
  opacity: number;
  /** The scrim behind a panel. */
  scrimOpacity?: number;
}

/** The inline style of the editor at a pose. `row` is the clip the row gives (phones only). */
export function poseFrame(layout: EditorLayout, pose: MorphPose, row: Inset | null): PoseFrame {
  const open = pose.kind === 'grow' ? pose.progress : 1 - pose.progress;
  if (layout === 'phone') {
    return { clipPath: insetCss(row ? lerpInset(row, FULL_INSET, open) : FULL_INSET), opacity: pose.opacity };
  }
  if (layout === 'panel') {
    return { translate: `${(1 - open) * 100}% 0`, opacity: pose.opacity, scrimOpacity: open };
  }
  return { translate: `0 ${(1 - open) * RISE_PX}px`, opacity: pose.opacity };
}
