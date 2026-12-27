import path from 'path';
import { expect, test } from 'playwright/test';
import { openScene, SCENES } from './ready';

/**
 * Takes the pictures kept in docs/v3/255-sections-build/bulk/, at desktop and 390, with the table and the
 * read-only table at 820 too. Skipped unless SECTIONS_SHOTS names the code being pictured:
 *
 *   SECTIONS_SHOTS=after pnpm exec playwright test -c tests/sections-255-bulk/playwright.config.ts pictures --project=chromium
 *
 * 'before' is taken in a checkout of the base commit (4855aa32) with only these laid over it: this folder,
 * src/v3/sections/bulk/fixtures.ts, src/v3/sections/bulk/screens.tsx and src/v3/fixtures/registry.ts, with
 * SECTIONS_SHOTS_DIR naming this checkout's picture folder. The pictures after Undo are 'after' only: the base
 * has no section entry in the Table.
 */
const phase = process.env.SECTIONS_SHOTS;
const out = process.env.SECTIONS_SHOTS_DIR ?? path.resolve(__dirname, '../../docs/v3/255-sections-build/bulk');

const DESKTOP = ['desktop', 1440, 900] as const;
const PHONE = ['390', 390, 844] as const;
const TABLET = ['820', 820, 1180] as const;

const AT_820 = ['S255-bulk', 'S255-bulk-viewer'];

for (const id of SCENES) {
  for (const [size, width, height] of AT_820.includes(id) ? [DESKTOP, PHONE, TABLET] : [DESKTOP, PHONE]) {
    test(`picture ${id} ${size}`, async ({ page, browserName }) => {
      test.skip(!phase || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
      await page.setViewportSize({ width, height });
      await openScene(page, id);
      // The scene's own opening steps and its springs have run.
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(out, `${phase}-${id}-${size}.png`), animations: 'disabled' });
    });
  }
}

for (const [size, width, height] of [DESKTOP, PHONE]) {
  test(`picture after Save and Undo of a conversion ${size}`, async ({ page, browserName }) => {
    test.skip(phase !== 'after' || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
    await page.setViewportSize({ width, height });
    await openScene(page, 'S255-bulk-undo');
    const grid = page.getByRole('table', { name: 'Table grid' });
    await grid.locator('tbody th').filter({ has: page.locator('textarea', { hasText: /^Fast Songs$/ }) }).click({ button: 'right' });
    await page.getByRole('button', { name: 'Convert to section' }).click();
    await page.getByRole('dialog', { name: 'Convert to section' }).getByRole('button', { name: 'Done' }).click();
    await page.locator('.v3-dbar').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.v3-dbar-msg')).toHaveText('Saved');
    await page.locator('button[aria-label="Undo"]:visible').click();
    await expect(page.locator('.v3-dbar-msg')).toContainText('1 change');
    await expect(grid.locator('tr.v3-dm-deleted')).toHaveCount(1);
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(out, `${phase}-S255-bulk-undo-${size}.png`), animations: 'disabled' });
  });
}
