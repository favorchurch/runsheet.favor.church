/** Issue 542: no scene scrolls the page sideways, at four widths, in Chromium and WebKit. */
import { expect, test } from 'playwright/test';
import { HEIGHTS, SCENES, openScene, sideways } from './scenes';

for (const width of [360, 390, 820, 1440] as const) {
  test.describe(`at ${width}`, () => {
    // No isMobile: a phone's browser would widen its own layout to hide what overflows.
    test.use({ viewport: { width, height: HEIGHTS[width] }, hasTouch: width < 900 });
    for (const scene of Object.keys(SCENES)) {
      test(`${scene} is no wider than the screen`, async ({ page }) => {
        await openScene(page, scene);
        expect(await sideways(page)).toBeLessThanOrEqual(width);
      });
    }
  });
}
