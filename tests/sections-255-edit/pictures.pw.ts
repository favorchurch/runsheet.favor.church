import path from 'path';
import { test } from 'playwright/test';
import { openScene, SCENES } from './ready';

/**
 * Takes the pictures kept in docs/v3/255-sections-build/edit/, at desktop and 390, with the sheet, the row menu
 * and the section editor at 820 too. Skipped unless SECTIONS_SHOTS names the code being pictured:
 *
 *   SECTIONS_SHOTS=after pnpm exec playwright test -c tests/sections-255-edit/playwright.config.ts pictures --project=chromium
 *
 * 'before' is taken in a checkout of the base commit with only these laid over it: this folder,
 * src/v3/sections/sheet/fixtures.ts, src/v3/sections/sheet/AfterRouter.tsx, src/v3/live-edit/fixtures/screens.tsx
 * and src/v3/fixtures/registry.ts, with SECTIONS_SHOTS_DIR naming this checkout's picture folder.
 */
const phase = process.env.SECTIONS_SHOTS;
const out = process.env.SECTIONS_SHOTS_DIR ?? path.resolve(__dirname, '../../docs/v3/255-sections-build/edit');

const DESKTOP = ['desktop', 1440, 900] as const;
const PHONE = ['390', 390, 844] as const;
const TABLET = ['820', 820, 1180] as const;

const AT_820 = ['S255-row-menu', 'S255-heading-menu', 'S255-convert', 'S255-timing', 'S255-editor'];
/** The base has no section sheet: these have no before picture. */
const NEW = /-(convert|timing)/;

for (const id of SCENES) {
  for (const [size, width, height] of AT_820.includes(id) ? [DESKTOP, PHONE, TABLET] : [DESKTOP, PHONE]) {
    test(`picture ${id} ${size}`, async ({ page, browserName }) => {
      test.skip(!phase || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
      test.skip(phase === 'before' && NEW.test(id), 'The base has no section sheet');
      await page.setViewportSize({ width, height });
      await openScene(page, id);
      // The scene's own opening steps and its springs have run.
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(out, `${phase}-${id}-${size}.png`), animations: 'disabled' });
    });
  }
}
