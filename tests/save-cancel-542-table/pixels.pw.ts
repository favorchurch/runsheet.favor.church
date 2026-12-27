import { expect, test } from 'playwright/test';

/**
 * Issue 542: with the switch off the Table is pixel for pixel as on main. These are fixture routes of the Table
 * that main has too, so the same file runs on both. Main has neither this file nor the config: copy the two into
 * the checkout of main first.
 *
 * R6-G07 and R6-G13 type into a text cell on a timer, so their pictures differ from run to run on main too.
 *
 *   on main:    PIXELS_DIR=<dir> pnpm exec playwright test -c tests/save-cancel-542-table/playwright.config.ts pixels --update-snapshots
 *   on a branch: PIXELS_DIR=<dir> pnpm exec playwright test -c tests/save-cancel-542-table/playwright.config.ts pixels
 */
test.skip(!process.env.PIXELS_DIR, 'Set PIXELS_DIR to compare the Table with main.');

const ROUTES = [
  'R301-table-key-roles-open',
  'R301-view-only-person-table',
  'R6-G01',
  'R6-G02',
  'R6-G05',
  'R6-G06',
  'R6-G07',
  'R6-G12',
  'R6-G13',
  'R6-G16',
];
const SIZES = [
  [390, 844],
  [820, 1180],
  [1440, 900],
] as const;

for (const route of ROUTES) {
  for (const [width, height] of SIZES) {
    test(`${route} at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.clock.setFixedTime(new Date('2026-12-13T01:47:00Z'));
      await page.goto(`/dev/v3/${route}`);
      await page.locator('.v3-bk-grid').waitFor();
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await page.evaluate(() => document.fonts.ready);
      // Past the steps a render starts from (a focused cell, typed text, a scroll).
      await page.waitForTimeout(1_500);
      expect(await page.screenshot({ animations: 'disabled', caret: 'hide' })).toMatchSnapshot(`${route}-${width}.png`, { threshold: 0, maxDiffPixels: 0 });
    });
  }
}
