import type { R7Target } from './renders';
import type { R7Note, R7Tolerance } from './r7';

/**
 * What the build is known to draw differently from the design's captures, and how much of each scene that is allowed to be
 * (issue 351, R7 acceptance). A scene is held to the strict ratio (0.1%, anti-aliasing noise) unless it is listed in
 * R7_RATIOS, and a listed scene carries the causes that apply to its size. Every cause has a source, so a reviewer can go and
 * look. None of these is a decision: each is a difference to fix, or for Rico to accept with a new stamp, and the report
 * lists them as open.
 */
export type R7Size = R7Target['size'];

export interface R7Cause extends R7Note {
  id: string;
  /** Sizes it shows at. */
  sizes: readonly R7Size[];
  /** The out-of-scope defect raised for it, where one was. */
  defect?: string;
}

const ALL: readonly R7Size[] = ['mobile', 'tablet', 'desktop'];

export const R7_CAUSES: readonly R7Cause[] = [
  {
    id: 'song-wrap',
    sizes: ['tablet'],
    reason:
      'At 820px the design wraps "Steadfast / Key D" onto a second line and the build keeps the song on one, so Slow Songs is 79px against the design\'s 96px and every row under it sits 17px higher. The song line has its space between the title and the key now (defect 201055), and its row is the one-line height DESIGN W1 gives. Why the design\'s text box is narrower is not yet found.',
    source: 'src/v3/bulk/songs/SongLine.tsx, bulk.css (T6)',
    defect: '201388',
  },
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
];

/**
 * Where each scene's difference is allowed to reach: the share of the frame, by "<size>-<scene>".
 *
 * Measured on the fixture gallery with the T6 fixes (201055 song space, 201057 phone reveal, 201058 list margin),
 * then rounded up to the next 0.1% with 0.15% of headroom. The captures are deterministic (a repeat run gives the same numbers), so a ratio is a
 * guard against the difference growing, not a margin for noise.
 */
export const R7_RATIOS: Readonly<Record<string, number>> = {
  'desktop-200-zoom': 0.002,
  'desktop-200-zoom-unpinned': 0.003,
  'desktop-attach-link': 0.006,
  'desktop-cell-menu': 0.007,
  'desktop-conflict': 0.004,
  'desktop-delete-confirm': 0.008,
  'desktop-drag-reorder': 0.023,
  'desktop-duration': 0.004,
  'desktop-empty-table': 0.002,
  'desktop-failed-save': 0.004,
  'desktop-fit-whole-table': 0.003,
  'desktop-grid': 0.004,
  'desktop-highlight': 0.005,
  'desktop-link-chip': 0.028,
  'desktop-live-service': 0.004,
  'desktop-long-content': 0.012,
  'desktop-people-editor': 0.004,
  'desktop-people-error': 0.004,
  'desktop-people-loading': 0.004,
  'desktop-people-no-results': 0.004,
  'desktop-people-offline': 0.004,
  'desktop-row-actions': 0.006,
  'desktop-saving': 0.004,
  'desktop-selected-cell': 0.004,
  'desktop-song-search': 0.004,
  'desktop-table-undo-redo': 0.004,
  'desktop-text-colour': 0.005,
  'desktop-text-editor': 0.005,
  'desktop-viewer': 0.006,
  'desktop-zoomed-out': 0.003,
  'mobile-200-zoom': 0.003,
  'mobile-200-zoom-unpinned': 0.010,
  'mobile-attach-link': 0.022,
  'mobile-cell-menu': 0.030,
  'mobile-conflict': 0.014,
  'mobile-delete-confirm': 0.027,
  'mobile-drag-reorder': 0.088,
  'mobile-duration': 0.018,
  'mobile-empty-table': 0.002,
  'mobile-failed-save': 0.016,
  'mobile-fit-whole-table': 0.062,
  'mobile-grid': 0.016,
  'mobile-highlight': 0.019,
  'mobile-link-chip': 0.035,
  'mobile-live-service': 0.012,
  'mobile-long-content': 0.038,
  'mobile-people-editor': 0.007,
  'mobile-people-error': 0.007,
  'mobile-people-loading': 0.007,
  'mobile-people-no-results': 0.007,
  'mobile-people-offline': 0.007,
  'mobile-row-actions': 0.028,
  'mobile-saving': 0.017,
  'mobile-selected-cell': 0.012,
  'mobile-song-search': 0.051,
  'mobile-table-undo-redo': 0.012,
  'mobile-text-colour': 0.019,
  'mobile-text-editor': 0.019,
  'mobile-viewer': 0.020,
  'mobile-zoomed-out': 0.034,
  'tablet-200-zoom': 0.006,
  'tablet-200-zoom-unpinned': 0.006,
  'tablet-attach-link': 0.054,
  'tablet-cell-menu': 0.057,
  'tablet-conflict': 0.050,
  'tablet-delete-confirm': 0.052,
  'tablet-drag-reorder': 0.074,
  'tablet-duration': 0.054,
  'tablet-empty-table': 0.002,
  'tablet-failed-save': 0.051,
  'tablet-fit-whole-table': 0.059,
  'tablet-grid': 0.050,
  'tablet-highlight': 0.055,
  'tablet-link-chip': 0.068,
  'tablet-live-service': 0.072,
  'tablet-long-content': 0.031,
  'tablet-people-editor': 0.051,
  'tablet-people-error': 0.051,
  'tablet-people-loading': 0.051,
  'tablet-people-no-results': 0.051,
  'tablet-people-offline': 0.051,
  'tablet-row-actions': 0.054,
  'tablet-saving': 0.050,
  'tablet-selected-cell': 0.050,
  'tablet-song-search': 0.053,
  'tablet-table-undo-redo': 0.050,
  'tablet-text-colour': 0.055,
  'tablet-text-editor': 0.055,
  'tablet-viewer': 0.011,
  'tablet-zoomed-out': 0.070,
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

/** The tolerance a scene is held to at a size, and what the difference is made of. */
export function r7ToleranceFor(target: Pick<R7Target, 'size' | 'scene'>): R7Tolerance {
  const ratio = R7_RATIOS[target.size + '-' + target.scene];
  if (ratio === undefined) return { ratio: 0.001, notes: [] };
  return { ratio, notes: R7_CAUSES.filter((cause) => cause.sizes.includes(target.size)).map(({ reason, source }) => ({ reason, source })) };
}
