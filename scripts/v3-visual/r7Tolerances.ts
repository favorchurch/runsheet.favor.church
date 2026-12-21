import type { R7Target } from './renders';
import type { R7Note, R7Tolerance } from './r7';
import { SONG_WRAP_LINE_PX } from './r7Footprint';

/**
 * What the build is known to draw differently from the design's captures, and how much of each scene that is allowed to be
 * (issue 351, R7 acceptance). A scene is held to the strict ratio (0.1%, anti-aliasing noise) unless it is listed in
 * R7_RATIOS, and a listed scene carries the shared causes of its size and the scene causes that name it. Every cause has a source,
 * so a reviewer can go and look. None of these is a decision: each is a difference to fix, or for Rico to accept with a new
 * stamp, and the report lists them as open. A scene above the strict ratio with no cause is a bug in this file (r7.test.ts).
 *
 * Every cause was measured in the browser on the fixture gallery, and each is in another task's files, so each is raised as an
 * out-of-scope defect. The eleven scene causes of the first R7 run (defects 201562-201572) were fixed by T6 R16 (b94c476b) and are
 * gone: their scenes fell to the size's Grid scene or below. Two defects are left and neither is isolated to a line (the song row
 * height, 201713, which also shows in the tablet link chip scene, and the Fit zoom drift, 201714), and they say so.
 */
export type R7Size = R7Target['size'];

export interface R7Cause extends R7Note {
  id: string;
  /** Sizes it shows at. */
  sizes: readonly R7Size[];
  /** The scenes it shows in. Omitted: every scene with a listed ratio (the shared causes). */
  scenes?: readonly string[];
  /** The out-of-scope defect raised for it, where one was. */
  defect?: string;
}

const ALL: readonly R7Size[] = ['mobile', 'tablet', 'desktop'];

export const R7_CAUSES: readonly R7Cause[] = [
  {
    id: 'undo-redo-tint',
    sizes: ALL,
    reason: 'The disabled Undo and Redo icons in the workspace bar are drawn in a slightly different tint from the design\'s.',
    source: 'src/v3/workspace/BulkBarTools.tsx, workspace.css (T2)',
  },
  {
    id: 'duration-text',
    sizes: ALL,
    reason: 'The Duration value and its unit sit a fraction of a pixel off the design\'s in every row.',
    source: 'src/v3/bulk/BulkGrid.tsx, bulk.css (T1)',
  },
  {
    id: 'footer-band',
    sizes: ['desktop', 'tablet'],
    reason: 'Issue 360 made the footer band under the table taller than the one the design was drawn on. It is left out of both images (maskFor in r7.ts).',
    source: 'issue 360, 745f7d1e',
  },
  {
    id: 'song-row-fraction',
    sizes: ['mobile', 'tablet'],
    reason: 'Song rows are 95.97px tall where the design\'s are 96px (line-height 1.298 on .v3-bk-song; 1.2985 makes them 96.00px), so rows below a song row sit a fraction of a pixel high and text in them is drawn 1px higher on part of the table.',
    source: 'src/v3/bulk/bulk.css, .v3-bk-song',
    defect: '201713',
  },
  {
    id: 'song-row-link-chip',
    sizes: ['tablet'],
    scenes: ['link-chip'],
    reason: 'With the link chip open the Detail cell is taller, so the rows below it, including both song rows, sit on different sub-pixel offsets than in the Grid scene, and text in them is drawn 1px off the design\'s. Fixing the song row height (1.2985) takes the scene from 3.30% to 0.21%.',
    source: 'src/v3/bulk/bulk.css, .v3-bk-song',
    defect: '201713',
  },
  {
    id: 'fit-row-drift',
    sizes: ['desktop', 'tablet'],
    scenes: ['fit-whole-table'],
    reason: 'At the Fit zoom the table is a fraction shorter than the design\'s: rows above the MC2 row match to the pixel, and from it down the build is 1px higher (tablet last row border at y 750, the design 751; desktop MC2 row text 1px higher, row borders equal).',
    source: 'the Fit zoom scale in src/v3/bulk/layout.ts or the zoom controller',
    defect: '201714',
  },
];

/**
 * Where each scene's difference is allowed to reach: the share of the frame, by "<size>-<scene>".
 *
 * Measured on the fixture gallery with the T6 fixes (201055 song space, 201057 phone reveal, 201058 list margin, 201388 normal tracking on the song button so the tablet song line wraps as the design's does, and T6 R16 b94c476b for 201562-201572),
 * then rounded up to the next 0.1% with 0.15% of headroom. The captures are deterministic (a repeat run gives the same numbers), so a ratio is a
 * guard against the difference growing, not a margin for noise.
 */
export const R7_RATIOS: Readonly<Record<string, number>> = {
  'desktop-200-zoom': 0.002,
  'desktop-200-zoom-unpinned': 0.003,
  'desktop-attach-link': 0.003,
  'desktop-cell-menu': 0.004,
  'desktop-conflict': 0.004,
  'desktop-delete-confirm': 0.004,
  'desktop-drag-reorder': 0.003,
  'desktop-duration': 0.003,
  'desktop-empty-table': 0.002,
  'desktop-failed-save': 0.004,
  'desktop-fit-whole-table': 0.007,
  'desktop-grid': 0.003,
  'desktop-highlight': 0.003,
  'desktop-link-chip': 0.003,
  'desktop-live-service': 0.003,
  'desktop-long-content': 0.003,
  'desktop-people-editor': 0.003,
  'desktop-people-error': 0.003,
  'desktop-people-loading': 0.003,
  'desktop-people-no-results': 0.003,
  'desktop-people-offline': 0.003,
  'desktop-row-actions': 0.004,
  'desktop-saving': 0.003,
  'desktop-selected-cell': 0.003,
  'desktop-song-search': 0.003,
  'desktop-table-undo-redo': 0.003,
  'desktop-text-colour': 0.003,
  'desktop-text-editor': 0.003,
  'desktop-viewer': 0.002,
  'desktop-zoomed-out': 0.002,
  'mobile-200-zoom': 0.003,
  'mobile-200-zoom-unpinned': 0.010,
  'mobile-attach-link': 0.004,
  'mobile-cell-menu': 0.008,
  'mobile-conflict': 0.008,
  'mobile-delete-confirm': 0.011,
  'mobile-drag-reorder': 0.011,
  'mobile-duration': 0.011,
  'mobile-empty-table': 0.002,
  'mobile-failed-save': 0.010,
  'mobile-fit-whole-table': 0.004,
  'mobile-grid': 0.010,
  'mobile-highlight': 0.006,
  'mobile-link-chip': 0.014,
  'mobile-live-service': 0.006,
  'mobile-long-content': 0.003,
  'mobile-people-editor': 0.005,
  'mobile-people-error': 0.005,
  'mobile-people-loading': 0.005,
  'mobile-people-no-results': 0.005,
  'mobile-people-offline': 0.006,
  'mobile-row-actions': 0.009,
  'mobile-saving': 0.011,
  'mobile-selected-cell': 0.006,
  'mobile-song-search': 0.007,
  'mobile-table-undo-redo': 0.006,
  'mobile-text-colour': 0.006,
  'mobile-text-editor': 0.006,
  'mobile-viewer': 0.006,
  'mobile-zoomed-out': 0.005,
  'tablet-200-zoom': 0.002,
  'tablet-200-zoom-unpinned': 0.006,
  'tablet-attach-link': 0.005,
  'tablet-cell-menu': 0.008,
  'tablet-conflict': 0.007,
  'tablet-delete-confirm': 0.008,
  'tablet-drag-reorder': 0.007,
  'tablet-duration': 0.007,
  'tablet-empty-table': 0.002,
  'tablet-failed-save': 0.007,
  'tablet-fit-whole-table': 0.007,
  'tablet-grid': 0.006,
  'tablet-highlight': 0.007,
  'tablet-link-chip': 0.035,
  'tablet-live-service': 0.008,
  'tablet-long-content': 0.005,
  'tablet-people-editor': 0.006,
  'tablet-people-error': 0.006,
  'tablet-people-loading': 0.006,
  'tablet-people-no-results': 0.006,
  'tablet-people-offline': 0.007,
  'tablet-row-actions': 0.006,
  'tablet-saving': 0.007,
  'tablet-selected-cell': 0.006,
  'tablet-song-search': 0.006,
  'tablet-table-undo-redo': 0.006,
  'tablet-text-colour': 0.007,
  'tablet-text-editor': 0.007,
  'tablet-viewer': 0.003,
  'tablet-zoomed-out': 0.005,
};

/**
 * Rows of the baseline that are known to be taller than the design's, by size and row index (0 is the first activity). None:
 * the list margin (defect 201058) is fixed, so every baseline row is the design's height, plus a song line where there is one.
 */
export const R7_KNOWN_ROW_DELTAS: Readonly<Record<R7Size, Readonly<Record<number, { delta: number; reason: string }>>>> = {
  mobile: {},
  tablet: {},
  desktop: {},
};

/**
 * What a song line that wraps adds to its row beyond the one line DESIGN W1 gives, by size. The design wraps "Steadfast / Key D" at 820px
 * (its Slow Songs row is 96px) and not at 390px or 1440px, so only tablet allows it (defect 201388, fixed by T6 A18).
 */
export const R7_SONG_WRAP_PX: Readonly<Record<R7Size, number>> = { mobile: 0, tablet: SONG_WRAP_LINE_PX, desktop: 0 };

/** The causes that name this scene at this size: what its difference has beyond the shared causes. */
export function r7SceneCauses(target: Pick<R7Target, 'size' | 'scene'>): R7Cause[] {
  return R7_CAUSES.filter((cause) => cause.scenes?.includes(target.scene) && cause.sizes.includes(target.size));
}

/** The tolerance a scene is held to at a size, and what the difference is made of. */
export function r7ToleranceFor(target: Pick<R7Target, 'size' | 'scene'>): R7Tolerance {
  const ratio = R7_RATIOS[target.size + '-' + target.scene];
  if (ratio === undefined) return { ratio: 0.001, notes: [] };
  const applies = (cause: R7Cause) => cause.sizes.includes(target.size) && (!cause.scenes || cause.scenes.includes(target.scene));
  return { ratio, notes: R7_CAUSES.filter(applies).map(({ reason, source }) => ({ reason, source })) };
}
