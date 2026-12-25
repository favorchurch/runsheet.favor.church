import path from 'path';
import { expect, test } from 'playwright/test';

/**
 * Takes the pictures kept in docs/v3/255-sections-build/read/. Skipped unless SECTIONS_SHOTS names the
 * code being pictured ('before' or 'after'). SECTIONS_SHOTS_DIR and SECTIONS_SHOTS_IDS let a copy of the
 * old code write here, with only the fixtures it can serve.
 */
const phase = process.env.SECTIONS_SHOTS;
const out = process.env.SECTIONS_SHOTS_DIR ?? path.resolve(__dirname, '../../docs/v3/255-sections-build/read');
const ids = (process.env.SECTIONS_SHOTS_IDS ?? 'S255-classic,S255-classic-plain,S255-pdf,S255-pdf-plain').split(',');

for (const id of ids) {
  for (const [size, width, height] of [
    ['desktop', 1440, 900],
    ['390', 390, 844],
  ] as const) {
    test(`picture ${id} ${size}`, async ({ page, browserName }) => {
      test.skip(!phase || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
      await page.setViewportSize({ width, height });
      await page.goto(`/dev/v3/${id}`);
      const ready = id.includes('pdf') ? page.getByTestId('pdf-page').first() : page.getByTestId('classic-fixture');
      await expect(ready).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(out, `${phase}-${id}-${size}.png`), fullPage: true });
    });
  }
}
