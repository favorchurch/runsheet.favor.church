import { expect, test, type Page } from 'playwright/test';

/** Runsheet 255: the PDF in a real browser. */

const WIDTHS = [
  [360, 780],
  [390, 844],
  [820, 1180],
  [1440, 900],
] as const;

async function open(page: Page, id: string) {
  await page.goto(`/dev/v3/${id}`);
}

/**
 * The page does not scroll sideways, and nothing reaches past it except inside an area that scrolls on
 * its own (the table's). Both are measured: a clipping ancestor would hide one from scrollWidth.
 */
async function expectNoSidewaysScroll(page: Page) {
  const found = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (element: Element) => {
      for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowX)) return true;
      }
      return false;
    };
    const past = Array.from(document.body.querySelectorAll('*')).filter((element) => {
      const box = element.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && (box.right > width + 1 || box.left < -1) && !scrolls(element);
    });
    return {
      scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - width,
      past: past.slice(0, 5).map((element) => `${element.tagName} ${String(element.getAttribute('class')).slice(0, 80)}`),
    };
  });
  expect(found.past).toEqual([]);
  expect(found.scroll).toBeLessThanOrEqual(0);
}

for (const [id, exports] of [
  ['S255-pdf', 3],
  ['S255-pdf-plain', 2],
] as const) {
  for (const [width, height] of WIDTHS) {
    test(`${id} at ${width} draws every export's pages`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, id);
      await expect(page.locator('section')).toHaveCount(exports);
      const pages = page.getByTestId('pdf-page');
      await expect(pages.first()).toBeVisible();
      for (const size of await pages.evaluateAll((images) => images.map((image) => (image as HTMLImageElement).naturalWidth))) {
        expect(size).toBeGreaterThan(1000);
      }
      await expectNoSidewaysScroll(page);
    });
  }
}
