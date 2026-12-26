/**
 * Issue 542: the states the review of the built screens asked to see that the stamped pictures do not have. One
 * list for the pictures in the repo and for the run's visual reviewer: the fixture, what tells that it is there,
 * and what must be on screen then. The selectors are Playwright's.
 */
export const REVIEW_SCENES: ReadonlyArray<readonly [name: string, fixture: string, shown: string]> = [
  // Review opens and its Back is pressed by the fixture: the bar is pictured a moment after it reads so.
  ['t-conflict', 't-conflict', '.v3-dbar[data-tone="review"]'],
  ['c-changed', 'c-changed', '.v3-ed .v3-fstate-local'],
  ['c-reorder', 'c-reorder', '.v3-ws-list [aria-pressed="true"]'],
  ['t-deleted', 't-deleted', '.v3-bk-grid tr button:has-text("Restore")'],
  ['compare-editor', 'x-compare', '.v3-ed .v3-fstate-local'],
  ['compare-leaving', 'x-compare-leaving', '[role="dialog"]:has-text("Save changes to MC2?")'],
  ['review-nothing-picked', 'ui-review-end', 'role=radio[checked=false]'],
  ['review-all-picked', 'ui-review-picked', 'role=radio[checked=true]'],
  ['editor-invalid', 'c-invalid', '.v3-ed [aria-invalid="true"]'],
  ['table-invalid', 't-invalid', '.v3-bk-grid [aria-invalid="true"]'],
  ['bars-128-largest', 'ui-bar-128', '[data-testid="bar-offline-unkept-128"] .v3-dbar'],
  ['t-unkept', 't-unkept', '.v3-dbar-stays'],
  ['c-unkept', 'c-unkept', '.v3-ed :text("Offline. Keep this page open.")'],
];

/** The viewports the run's reviewer takes them at. */
export const REVIEW_SIZES = [
  [1440, 900],
  [390, 844],
  [820, 1180],
  [360, 780],
] as const;
