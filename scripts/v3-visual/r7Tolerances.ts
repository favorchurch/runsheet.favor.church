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
 * The scene causes were measured in the browser on the fixture gallery: the fix named in the defect was injected as CSS, and the
 * scene's difference fell to the size's Grid scene (which holds only the shared causes), as the defect says. Each is in another
 * task's files (bulk.css, workspace.css), so each is raised as an out-of-scope defect. Three are not isolated to a line (placeholder-colour,
 * format-bar-edge, song-row-fraction) and say so.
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
    id: 'lifted-row',
    sizes: ALL,
    scenes: ['drag-reorder'],
    reason: 'The lifted row is filled differently: its People cell is white where the design\'s is sage, and its selected Activity cell is sage where the design\'s is near white (tr[data-lifted] > * loses to td.v3-bk-ro.v3-bk-ppl and paints over the selected cell).',
    source: 'src/v3/bulk/bulk.css, tr[data-lifted] > *; design .r3-moving td',
    defect: '201562',
  },
  {
    id: 'song-sheet',
    sizes: ['mobile', 'tablet'],
    scenes: ['song-search'],
    reason: 'The Song sheet is 8px shorter below its list (17px from the last option to the sheet bottom, the design 25px), so the sheet sits 8px lower and everything in it shifts with it.',
    source: 'src/v3/bulk/bulk.css, .v3-bk-people and .v3-bk-prole padding',
    defect: '201563',
  },
  {
    id: 'edit-features',
    sizes: ALL,
    scenes: ['text-editor', 'text-colour', 'highlight', 'long-content', 'attach-link'],
    reason: 'Text in an open Detail cell sets with a double-storey a and about 1% narrower: the build has no font: inherit on the editor, so ProseMirror\'s font-feature-settings "liga" 0 replaces the grid\'s cv11 and tnum.',
    source: 'src/v3/bulk/bulk.css, .v3-rte-c in the grid; design .v3-bk-grid .r3-cell .v3-rte-c',
    defect: '201564',
  },
  {
    id: 'menu-fab',
    sizes: ['mobile', 'tablet'],
    scenes: ['cell-menu', 'row-actions'],
    reason: 'The View and Aa floating buttons stay on screen under the open cell menu below 900px; the design hides them.',
    source: 'src/v3/bulk/bulk.css, :has(.v3-bk-people) :is(.tc-float, .v3-ws-fab); design .r3-menu',
    defect: '201565',
  },
  {
    id: 'menu-item-border',
    sizes: ALL,
    scenes: ['cell-menu', 'row-actions'],
    reason: 'Cell menu labels start 1px further left than the design\'s: .v3-bk-mi has border 0 where the design\'s menu rows keep a 1px border.',
    source: 'src/v3/bulk/bulk.css, .v3-bk-mi',
    defect: '201566',
  },
  {
    id: 'viewer-title-weight',
    sizes: ALL,
    scenes: ['viewer'],
    reason: 'View-only Activity names are bold; the design\'s are regular. The bold applies to .v3-bk-title .v3-bk-view in every cell, the design\'s to editable cells only.',
    source: 'src/v3/bulk/bulk.css, .v3-bk-title .v3-bk-view; design .r3-cell.v3-bk-title .v3-bk-view',
    defect: '201567',
  },
  {
    id: 'confirm-heading-weight',
    sizes: ALL,
    scenes: ['delete-confirm'],
    reason: 'The delete confirmation\'s heading is weight 400 (the page reset); the design\'s is 700.',
    source: 'src/v3/bulk/bulk.css, .v3-bk-confirm h2',
    defect: '201568',
  },
  {
    id: 'chip-line-height',
    sizes: ALL,
    scenes: ['link-chip'],
    reason: 'The link chip sets line-height 1.3 where the design\'s inherits 1.5, so it is 0.75px shorter and every row below it sits a pixel higher.',
    source: 'src/v3/bulk/bulk.css, .v3-bk-chip',
    defect: '201569',
  },
  {
    id: 'placeholder-colour',
    sizes: ['mobile', 'tablet'],
    scenes: ['song-search', 'attach-link'],
    reason: 'Placeholder text in the Song search and the link field is lighter than the design\'s (rgb 141 against 117). The global rule that lightens it is not isolated.',
    source: 'src/v3/bulk/bulk.css, or a global rule the design\'s studio did not load',
    defect: '201570',
  },
  {
    id: 'format-bar-edge',
    sizes: ['mobile', 'tablet'],
    scenes: ['text-editor', 'text-colour', 'highlight', 'long-content', 'attach-link'],
    reason: 'The Highlight swatch at the right edge of the formatting tools strip is darker toward its right edge than the design\'s.',
    source: 'src/v3/workspace/BulkBarTools.tsx, workspace.css',
    defect: '201571',
  },
  {
    id: 'song-row-fraction',
    sizes: ['mobile', 'tablet'],
    scenes: ['attach-link'],
    reason: 'Song rows are 96.03px tall where the design\'s are 96px, so below a row of whole pixels the first line of the song text sits 1px lower.',
    source: 'src/v3/bulk/bulk.css, .v3-bk-song',
    defect: '201572',
  },
];

/**
 * Where each scene's difference is allowed to reach: the share of the frame, by "<size>-<scene>".
 *
 * Measured on the fixture gallery with the T6 fixes (201055 song space, 201057 phone reveal, 201058 list margin, 201388 normal tracking on the song button so the tablet song line wraps as the design's does),
 * then rounded up to the next 0.1% with 0.15% of headroom. The captures are deterministic (a repeat run gives the same numbers), so a ratio is a
 * guard against the difference growing, not a margin for noise.
 */
export const R7_RATIOS: Readonly<Record<string, number>> = {
  'desktop-200-zoom': 0.002,
  'desktop-200-zoom-unpinned': 0.003,
  'desktop-attach-link': 0.005,
  'desktop-cell-menu': 0.006,
  'desktop-conflict': 0.004,
  'desktop-delete-confirm': 0.007,
  'desktop-drag-reorder': 0.022,
  'desktop-duration': 0.003,
  'desktop-empty-table': 0.002,
  'desktop-failed-save': 0.004,
  'desktop-fit-whole-table': 0.003,
  'desktop-grid': 0.003,
  'desktop-highlight': 0.004,
  'desktop-link-chip': 0.028,
  'desktop-live-service': 0.003,
  'desktop-long-content': 0.012,
  'desktop-people-editor': 0.003,
  'desktop-people-error': 0.003,
  'desktop-people-loading': 0.003,
  'desktop-people-no-results': 0.003,
  'desktop-people-offline': 0.003,
  'desktop-row-actions': 0.006,
  'desktop-saving': 0.003,
  'desktop-selected-cell': 0.003,
  'desktop-song-search': 0.004,
  'desktop-table-undo-redo': 0.003,
  'desktop-text-colour': 0.004,
  'desktop-text-editor': 0.004,
  'desktop-viewer': 0.006,
  'desktop-zoomed-out': 0.002,
  'mobile-200-zoom': 0.003,
  'mobile-200-zoom-unpinned': 0.010,
  'mobile-attach-link': 0.013,
  'mobile-cell-menu': 0.020,
  'mobile-conflict': 0.004,
  'mobile-delete-confirm': 0.018,
  'mobile-drag-reorder': 0.077,
  'mobile-duration': 0.007,
  'mobile-empty-table': 0.002,
  'mobile-failed-save': 0.006,
  'mobile-fit-whole-table': 0.004,
  'mobile-grid': 0.006,
  'mobile-highlight': 0.008,
  'mobile-link-chip': 0.029,
  'mobile-live-service': 0.002,
  'mobile-long-content': 0.038,
  'mobile-people-editor': 0.006,
  'mobile-people-error': 0.006,
  'mobile-people-loading': 0.006,
  'mobile-people-no-results': 0.006,
  'mobile-people-offline': 0.006,
  'mobile-row-actions': 0.022,
  'mobile-saving': 0.007,
  'mobile-selected-cell': 0.002,
  'mobile-song-search': 0.051,
  'mobile-table-undo-redo': 0.002,
  'mobile-text-colour': 0.008,
  'mobile-text-editor': 0.008,
  'mobile-viewer': 0.020,
  'mobile-zoomed-out': 0.003,
  'tablet-200-zoom': 0.002,
  'tablet-200-zoom-unpinned': 0.006,
  'tablet-attach-link': 0.007,
  'tablet-cell-menu': 0.011,
  'tablet-conflict': 0.005,
  'tablet-delete-confirm': 0.009,
  'tablet-drag-reorder': 0.028,
  'tablet-duration': 0.004,
  'tablet-empty-table': 0.002,
  'tablet-failed-save': 0.005,
  'tablet-fit-whole-table': 0.002,
  'tablet-grid': 0.004,
  'tablet-highlight': 0.006,
  'tablet-link-chip': 0.046,
  'tablet-live-service': 0.004,
  'tablet-long-content': 0.016,
  'tablet-people-editor': 0.004,
  'tablet-people-error': 0.004,
  'tablet-people-loading': 0.004,
  'tablet-people-no-results': 0.004,
  'tablet-people-offline': 0.004,
  'tablet-row-actions': 0.009,
  'tablet-saving': 0.004,
  'tablet-selected-cell': 0.004,
  'tablet-song-search': 0.008,
  'tablet-table-undo-redo': 0.004,
  'tablet-text-colour': 0.006,
  'tablet-text-editor': 0.006,
  'tablet-viewer': 0.011,
  'tablet-zoomed-out': 0.002,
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
