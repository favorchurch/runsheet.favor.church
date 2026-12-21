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
    id: 'song-line',
    sizes: ALL,
    reason:
      'The song line under an activity has no space between the title and the key: 2px from the key\'s margin, where the design has that margin and a text space (about 5px). ' +
      'At 820px the design wraps "Steadfast / Key D" onto a second line and the build keeps it on one, so Slow Songs is 79px against the design\'s 96px and every row under it sits 17px higher. That shift is most of the tablet scenes\' difference.',
    source: 'src/v3/bulk/songs/SongLine.tsx (T6)',
    defect: '201055',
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
    id: 'reveal-margin',
    sizes: ['mobile'],
    reason:
      'A cell opened or selected on a phone is scrolled into view with 12px of the previous column left showing beside the pinned Activity column (scroll-margin-left: var(--s3)). The design leaves the cell flush against it, so every column shifts 12px.',
    source: 'src/v3/bulk/bulk.css:492 (T1)',
    defect: '201057',
  },
  {
    id: 'list-margin',
    sizes: ['tablet'],
    reason:
      'A Detail cell with a bulleted list is 3px taller than the design\'s: .runsheet-rich-text ul takes margin 0.15em (2.4px) above the list. At 820px that is the MC2 row, 118px against 115px, and every row under it sits 3px lower.',
    source: 'the shared .runsheet-rich-text list rule (R7_KNOWN_ROW_DELTAS carries the row)',
    defect: '201058',
  },
  {
    id: 'footer-band',
    sizes: ['desktop', 'tablet'],
    reason: 'Issue 360 made the footer band under the table taller than the one the design was drawn on. It is left out of both images (maskFor in r7.ts).',
    source: 'issue 360, 745f7d1e',
  },
];

/** On a phone these scenes have a Detail cell selected or open, so the table is scrolled to it (see reveal-margin above). */
export const R7_MOBILE_DETAIL_SCENES: readonly string[] = [
  'selected-cell',
  'text-editor',
  'table-undo-redo',
  'text-colour',
  'highlight',
  'live-service',
  'attach-link',
  'link-chip',
  'long-content',
  'failed-save',
  'conflict',
];

/** Where each scene's difference is allowed to reach: the share of the frame, by "<size>-<scene>". */
/*
 * Measured on the fixture gallery at the stamped revision, then rounded up with 0.15% of headroom. The captures are
 * deterministic (a repeat run gives the same numbers), so a ratio is a guard against the difference growing, not a margin for noise.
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
  'desktop-fit-whole-table': 0.009,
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
  'desktop-zoomed-out': 0.004,
  'mobile-200-zoom': 0.003,
  'mobile-200-zoom-unpinned': 0.010,
  'mobile-attach-link': 0.064,
  'mobile-cell-menu': 0.029,
  'mobile-conflict': 0.061,
  'mobile-delete-confirm': 0.026,
  'mobile-drag-reorder': 0.087,
  'mobile-duration': 0.017,
  'mobile-empty-table': 0.002,
  'mobile-failed-save': 0.063,
  'mobile-fit-whole-table': 0.063,
  'mobile-grid': 0.015,
  'mobile-highlight': 0.041,
  'mobile-link-chip': 0.077,
  'mobile-live-service': 0.055,
  'mobile-long-content': 0.126,
  'mobile-people-editor': 0.007,
  'mobile-people-error': 0.007,
  'mobile-people-loading': 0.007,
  'mobile-people-no-results': 0.007,
  'mobile-people-offline': 0.007,
  'mobile-row-actions': 0.028,
  'mobile-saving': 0.016,
  'mobile-selected-cell': 0.055,
  'mobile-song-search': 0.051,
  'mobile-table-undo-redo': 0.054,
  'mobile-text-colour': 0.041,
  'mobile-text-editor': 0.059,
  'mobile-viewer': 0.023,
  'mobile-zoomed-out': 0.034,
  'tablet-200-zoom': 0.005,
  'tablet-200-zoom-unpinned': 0.006,
  'tablet-attach-link': 0.057,
  'tablet-cell-menu': 0.059,
  'tablet-conflict': 0.053,
  'tablet-delete-confirm': 0.054,
  'tablet-drag-reorder': 0.077,
  'tablet-duration': 0.056,
  'tablet-empty-table': 0.002,
  'tablet-failed-save': 0.053,
  'tablet-fit-whole-table': 0.058,
  'tablet-grid': 0.052,
  'tablet-highlight': 0.057,
  'tablet-link-chip': 0.070,
  'tablet-live-service': 0.070,
  'tablet-long-content': 0.031,
  'tablet-people-editor': 0.053,
  'tablet-people-error': 0.053,
  'tablet-people-loading': 0.053,
  'tablet-people-no-results': 0.053,
  'tablet-people-offline': 0.053,
  'tablet-row-actions': 0.057,
  'tablet-saving': 0.052,
  'tablet-selected-cell': 0.052,
  'tablet-song-search': 0.056,
  'tablet-table-undo-redo': 0.052,
  'tablet-text-colour': 0.057,
  'tablet-text-editor': 0.057,
  'tablet-viewer': 0.042,
  'tablet-zoomed-out': 0.071,
};

/** Rows of the baseline that are known to be taller than the design's, by size and row index (0 is the first activity). */
export const R7_KNOWN_ROW_DELTAS: Readonly<Record<R7Size, Readonly<Record<number, { delta: number; reason: string }>>>> = {
  mobile: {},
  tablet: {
    8: {
      delta: 3,
      reason:
        'MC2 has a bulleted list in Detail: .runsheet-rich-text ul takes margin 0.15em (2.4px) above it and the row ends up 118px against the design\'s 115px (defect:201058).',
    },
  },
  desktop: {},
};

/** The tolerance a scene is held to at a size, and what the difference is made of. */
export function r7ToleranceFor(target: Pick<R7Target, 'size' | 'scene'>): R7Tolerance {
  const ratio = R7_RATIOS[target.size + '-' + target.scene];
  if (ratio === undefined) return { ratio: 0.001, notes: [] };
  return { ratio, notes: R7_CAUSES.filter((cause) => cause.sizes.includes(target.size)).map(({ reason, source }) => ({ reason, source })) };
}
