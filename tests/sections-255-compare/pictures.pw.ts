import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { openCompare } from './ready';

/**
 * Takes the pictures kept in docs/v3/255-sections-build/compare/, whole pages at desktop and 390. Skipped
 * unless SECTIONS_SHOTS names the code being pictured. 'before' is taken with CompareTable.tsx,
 * compareModel.ts and actions.css as they were before the headings, over the same made-up services. The
 * old code serves every compare screen, so each has a before picture. `no-sections` is the D11-ws
 * comparison of runsheets without headings, which must look the same before and after. The Duplicate and
 * Delete sheets are pictured as they open, after only.
 */
const phase = process.env.SECTIONS_SHOTS;
const out = path.resolve(__dirname, '../../docs/v3/255-sections-build/compare');

const SIZES = [
  ['desktop', 1440, 900],
  ['390', 390, 844],
] as const;

/** A full-page picture does not open up a list that scrolls inside the page: grow the viewport until none does. */
async function showWholeHeight(page: Page, width: number, height: number) {
  const hidden = () =>
    page.evaluate(() =>
      Math.max(
        0,
        ...Array.from(document.body.querySelectorAll('*'))
          .filter((element) => ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
          .map((element) => element.scrollHeight - element.clientHeight),
      ),
    );
  let tall = height;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const more = await hidden();
    if (more <= 0) return;
    tall += more;
    await page.setViewportSize({ width, height: tall });
  }
  expect(await hidden()).toBeLessThanOrEqual(0);
}

for (const [id, services, name] of [
  ['S255-compare', 2, 'S255-compare'],
  ['S255-compare-four', 4, 'S255-compare-four'],
  ['S255-compare-differs', 2, 'S255-compare-differs'],
  ['D11-ws?with=b', 2, 'D11-ws-no-sections'],
] as const) {
  for (const [size, width, height] of SIZES) {
    test(`picture ${name} ${size}`, async ({ page, browserName }) => {
      test.skip(!phase || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
      await page.setViewportSize({ width, height });
      await openCompare(page, id, services);
      // The dev server's own badge floats over the page and would cover a row.
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await showWholeHeight(page, width, height);
      // Bars fixed to the viewport would lie across the middle of a full-page picture: make it as tall as the page.
      await page.setViewportSize({ width, height: Math.max(height, await page.evaluate(() => document.documentElement.scrollHeight)) });
      const shot = (suffix: string) => page.screenshot({ path: path.join(out, `${phase}-${name}-${size}${suffix}.png`), fullPage: true });
      await shot('');
      // Four services are wider than a phone: a second picture has the table scrolled across.
      const scrolled = await page.locator('.v3-cmp-xs').evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
        return element.scrollLeft > 0;
      });
      if (scrolled) await shot('-scrolled');
    });
  }
}

for (const id of ['S255-sheet-duplicate', 'S255-sheet-delete']) {
  for (const [size, width, height] of SIZES) {
    test(`picture ${id} ${size}`, async ({ page, browserName }) => {
      test.skip(phase !== 'after' || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
      await page.setViewportSize({ width, height });
      await page.goto(`/dev/v3/${id}`);
      await expect(page.getByRole('dialog')).toContainText('15 activities');
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await page.evaluate(() => document.fonts.ready);
      // The sheet fades in from script, which the screenshot's own animation switch does not finish.
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(out, `${phase}-${id}-${size}.png`), animations: 'disabled' });
    });
  }
}
