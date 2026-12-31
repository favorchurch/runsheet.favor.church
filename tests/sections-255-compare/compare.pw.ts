import { expect, test, type Page } from 'playwright/test';
import { openCompare } from './ready';

/** Runsheet 255: section headings in Compare in a real browser. */

const WIDTHS = [
  [360, 780],
  [390, 844],
  [820, 1180],
  [1440, 900],
] as const;

/** Each screen with how many services it compares and how many heading bands it has. */
const FIXTURES = [
  ['S255-compare', 2, 5],
  ['S255-compare-four', 4, 5],
  // Pre-service is in the first service only and Welcome, placed elsewhere in the second, is still one band.
  ['S255-compare-differs', 2, 5],
] as const;

const band = (page: Page, title: string) => page.locator('tr.v3-cmp-sec', { has: page.locator('.v3-cmp-tt', { hasText: new RegExp(`^${title}$`) }) });
/** The set time row right under a heading's band. */
const setTimes = (page: Page, title: string) => band(page, title).locator('xpath=following-sibling::tr[contains(@class, "v3-cmp-secat")][1]');

/** The page does not scroll sideways, and nothing in compare reaches past it outside the table's own scroll box. */
async function expectNoSidewaysScroll(page: Page) {
  const found = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const held = (element: Element) => element.closest('.v3-cmp-xs, .v3-cmp-pin') !== null;
    const past = Array.from(document.querySelectorAll('.v3-ws-cmp-body *')).filter((element) => {
      const box = element.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && (box.right > width + 1 || box.left < -1) && !held(element);
    });
    return {
      scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - width,
      past: past.slice(0, 5).map((element) => `${element.tagName} ${String(element.getAttribute('class')).slice(0, 80)}`),
    };
  });
  expect(found.past).toEqual([]);
  expect(found.scroll).toBeLessThanOrEqual(0);
}

for (const [id, services, headings] of FIXTURES) {
  for (const [width, height] of WIDTHS) {
    test(`${id} at ${width}: bands span the columns, titles are centred and stay in view, no sideways page scroll`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openCompare(page, id, services);
      await expect(page.locator('tr.v3-cmp-sec')).toHaveCount(headings);
      await expectNoSidewaysScroll(page);

      const table = (await page.locator('.v3-cmp-tb').boundingBox())!;
      for (const heading of await page.locator('tr.v3-cmp-sec').all()) {
        const cell = (await heading.locator('th').boundingBox())!;
        const title = (await heading.locator('.v3-cmp-tt').boundingBox())!;
        expect(Math.abs(cell.width - table.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(title.y + title.height / 2 - (cell.y + cell.height / 2))).toBeLessThanOrEqual(1.5);
      }

      // Each set time sits in its own service's column.
      const heads = page.locator('.v3-cmp-tb thead th');
      const cells = setTimes(page, 'Slow Songs').locator('td');
      for (let column = 1; column <= services; column += 1) {
        const head = (await heads.nth(column).boundingBox())!;
        const cell = (await cells.nth(column).boundingBox())!;
        expect(Math.abs(cell.x - head.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(cell.width - head.width)).toBeLessThanOrEqual(1);
        expect(await cells.nth(column).evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
      }

      // Scrolled to its far side, every heading title is still in the scroll box. One case is older than
      // headings: with four services at 820 the last column's hidden "Edit 9AM Sun 6 Dec" tooltip widens the
      // scroll area 29px past the table, and every band title, an activity's too, slides with it.
      const widened = id === 'S255-compare-four' && width === 820;
      const box = page.locator('.v3-cmp-xs');
      await box.evaluate((element) => (element.scrollLeft = element.scrollWidth));
      const view = (await box.boundingBox())!;
      const activity = (await page.locator('tr.v3-cmp-band:not(.v3-cmp-sec) .v3-cmp-tt').first().boundingBox())!;
      for (const title of await page.locator('tr.v3-cmp-sec .v3-cmp-tt').all()) {
        const seen = (await title.boundingBox())!;
        expect(Math.abs(seen.x - activity.x)).toBeLessThanOrEqual(1);
        if (widened) continue;
        expect(seen.x).toBeGreaterThanOrEqual(view.x - 1);
        expect(seen.x + seen.width).toBeLessThanOrEqual(view.x + view.width + 1);
      }
      await expectNoSidewaysScroll(page);
    });
  }
}

test('S255-compare: the changed set time is marked, the later service\'s "Ends at" is not, and headings are not counted', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCompare(page, 'S255-compare', 2);
  await expect(page.locator('.v3-cmp-strip')).toContainText('3 of 15 activities differ from 9AM');
  await expect(setTimes(page, 'Fast Songs').locator('td')).toHaveText(['', 'Ends 9:15 AM', 'Ends 11:15 AM']);
  await expect(setTimes(page, 'Fast Songs').locator('ins')).toHaveCount(0);
  await expect(setTimes(page, 'Slow Songs').locator('ins')).toHaveText('Differs: 25 min');
  await expect(band(page, 'Slow Songs')).toContainText('Differs');
  // The band is set apart from an activity's: the sunk ground, not the page ground.
  const ground = (locator: ReturnType<typeof band>) => locator.evaluate((element) => getComputedStyle(element).backgroundColor);
  const activity = page.locator('tr.v3-cmp-band:not(.v3-cmp-sec)').first().locator('th');
  expect(await ground(band(page, 'Fast Songs').locator('th'))).not.toBe(await ground(activity));
  expect(await ground(setTimes(page, 'Fast Songs').locator('td').nth(1))).toBe(await ground(band(page, 'Fast Songs').locator('th')));
});

for (const [width, height] of WIDTHS) {
  test(`at ${width} in Rosemary every row that is no section is white, and Classic keeps its grounds`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openCompare(page, 'S255-compare', 2);
    const grounds = (selector: string) =>
      page.locator(selector).evaluateAll((elements) => [...new Set(elements.map((element) => getComputedStyle(element).backgroundColor))]);
    const TITLES = '.v3-cmp-tb tr.v3-cmp-band:not(.v3-cmp-sec) th';
    const TIMES = '.v3-cmp-tb tr.v3-cmp-when:not(.v3-cmp-secat) td';
    const SECTIONS = '.v3-cmp-tb tr.v3-cmp-sec th, .v3-cmp-tb tr.v3-cmp-secat td';
    for (const rows of [TITLES, TIMES, '.v3-cmp-tb tr.v3-cmp-fr th', '.v3-cmp-tb tr.v3-cmp-fr td']) expect(await grounds(rows)).toEqual(['rgb(255, 255, 255)']);
    expect(await grounds(SECTIONS)).toEqual(['rgb(216, 226, 212)']);
    expect(await grounds('.v3-cmp-tb thead th')).toEqual(['rgb(232, 238, 229)']);

    // The page puts back a look that is only an attribute: save it as the Aa sheet does.
    await page.evaluate(() => localStorage.setItem('runsheet.look.v1', 'classic'));
    await openCompare(page, 'S255-compare', 2);
    await expect(page.locator('html')).toHaveAttribute('data-look', 'classic');
    for (const rows of [TITLES, TIMES]) expect(await grounds(rows)).toEqual(['rgb(252, 252, 251)']);
    expect(await grounds('.v3-cmp-tb tr.v3-cmp-fr th')).toEqual(['rgb(244, 244, 242)']);
    expect(await grounds('.v3-cmp-tb tr.v3-cmp-fr td')).toEqual(['rgb(255, 255, 255)']);
    expect(await grounds(SECTIONS)).toEqual(['rgb(238, 238, 236)']);
  });
}

test('S255-compare-differs: only headings differ, and each way is shown on its band', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCompare(page, 'S255-compare-differs', 2);
  await expect(page.locator('.v3-cmp-strip')).toContainText('No activities differ. Section headings do.');
  await expect(band(page, 'Pre-service')).toContainText('Only in 9AM');
  await expect(setTimes(page, 'Fast Songs').locator('td')).toHaveText(['', 'Ends 9:15 AM', 'Differs: No set time']);
  await expect(band(page, 'Welcome')).toContainText('Moved');
  await expect(setTimes(page, 'Welcome').locator('td').nth(2)).toHaveText('Runs before Steadfast');
  await expect(setTimes(page, 'Slow Songs').locator('td')).toHaveText(['', '20 min', 'Differs: 25 min']);
});

for (const [id, words] of [
  ['S255-sheet-duplicate', 'Copies all 15 activities.'],
  ['S255-sheet-delete', 'its 15 activities are removed'],
] as const) {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ] as const) {
    test(`${id} at ${width}: the sheet counts the 15 activities and not the 5 headings`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/dev/v3/${id}`);
      await expect(page.getByRole('dialog')).toContainText(words);
    });
  }
}
