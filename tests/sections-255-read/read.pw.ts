import { expect, test, type Page } from 'playwright/test';
import { STORAGE_KEY_VIEW_MODE } from '../../src/lib/userPreferences';
import { setUpState } from './ready';

/** Runsheet 255: Classic and the PDF in a real browser. */

const WIDTHS = [
  [360, 780],
  [390, 844],
  [820, 1180],
  [1440, 900],
] as const;

async function open(page: Page, id: string, view?: 'grid' | 'cards') {
  if (view) await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [STORAGE_KEY_VIEW_MODE, view]);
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

for (const id of ['S255-classic', 'S255-classic-over', 'S255-classic-plain']) {
  for (const [width, height] of WIDTHS) {
    for (const view of ['grid', 'cards'] as const) {
      test(`${id} ${view} at ${width} does not scroll sideways`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await open(page, id, view);
        const rows = view === 'grid' ? page.getByTestId('table-overflow-container') : page.locator('[id^="card_item_"]').first();
        await expect(rows).toBeVisible();
        await expectNoSidewaysScroll(page);
      });
    }
  }
}

for (const id of ['S255-classic-compare', 'S255-classic-compare-full', 'S255-classic-compare-keys']) {
  for (const [width, height] of WIDTHS) {
    test(`${id} at ${width} does not scroll sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, id);
      await expect(page.locator('[data-section]').first()).toBeVisible();
      await expectNoSidewaysScroll(page);
      // The list under the toolbar scrolls on its own, which would hide a band wider than the view. Only a
      // band's own table may scroll sideways.
      const over = await page
        .getByTestId('classic-fixture')
        .locator('.flex-1.overflow-auto')
        .evaluate((list) => list.scrollWidth - list.clientWidth);
      expect(over).toBeLessThanOrEqual(0);
    });
  }
}

test('S255-classic-compare-full: the frame grows with its list, so the page scrolls instead', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'S255-classic-compare-full');
  await expect(page.locator('[data-section]')).toHaveCount(5);
  const list = page.getByTestId('classic-fixture').locator('.flex-1.overflow-auto');
  expect(await list.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(900);
});

for (const id of ['S255-classic-diff', 'S255-classic-live', 'S255-classic-heading-edit']) {
  for (const [width, height] of WIDTHS) {
    test(`${id} at ${width} does not scroll sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, id);
      await expect(setUpState(page, id, width)!).toBeVisible();
      await expectNoSidewaysScroll(page);
    });
  }
}

test('S255-classic-compare: each heading is a band, and only Slow Songs\' set time was changed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'S255-classic-compare');
  await expect(page.locator('[data-section]')).toHaveCount(5);
  await expect(page.locator('[data-section] tbody tr', { hasText: 'Set time' }).locator('td:not(:first-child)')).toHaveText([
    'Ends 9:15 AM',
    'Ends 9:15 AM',
    '20 min',
    '25 min',
  ]);
});

test('S255-classic-over: the songs run past the set end and what follows keeps its time', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'S255-classic-over', 'grid');
  const start = (title: string) => page.locator('tbody tr', { hasText: title }).getByTestId('sticky-time-cell');
  await expect(start('The Joy')).toHaveText('9:08:00 AM');
  await expect(start('MC1')).toHaveText('9:15:00 AM');
});

test('S255-classic table: headings have a set time and no start, and the end and total are the walk\'s', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'S255-classic', 'grid');
  const headings = page.locator('tbody tr[data-section]');
  await expect(headings).toHaveCount(5);
  await expect(headings.getByTestId('section-set-time')).toHaveText(['', 'Ends 9:15 AM', '', '20 min', '']);
  await expect(headings.getByTestId('sticky-time-cell')).toHaveText(['', '', '', '', '']);
  // A heading is a row of its own height, not a part of the row above.
  for (const box of await headings.evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height))) {
    expect(box).toBeGreaterThan(20);
  }
  await expect(page.locator('tfoot')).toContainText('Activity time:');
});

test('S255-classic cards at 390: a heading card has a set time and no start, and its editor no duration field', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'S255-classic');
  const headings = page.locator('[id^="card_item_"][data-section]');
  await expect(headings).toHaveCount(5);
  await expect(headings.nth(1).getByTestId('section-set-time')).toHaveText('Ends 9:15 AM');
  await headings.nth(1).locator('h4').click();
  await expect(page.getByText('Section heading · Ends 9:15 AM')).toBeVisible();
  await expect(page.getByText('Segment Duration (HH:MM:SS)')).toHaveCount(0);
  await expectNoSidewaysScroll(page);
});

test('S255-classic cards at 390: a heading\'s title is larger than an activity\'s', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'S255-classic');
  const sizes = (selector: string) =>
    page.locator(selector).evaluateAll((titles) => titles.map((title) => parseFloat(getComputedStyle(title).fontSize)));
  await expect(page.locator('[id^="card_item_"][data-section] h4')).toHaveCount(5);
  const headings = await sizes('[id^="card_item_"][data-section] h4');
  const activities = await sizes('[id^="card_item_"]:not([data-section]) h4');
  expect(activities.length).toBeGreaterThan(0);
  expect(Math.min(...headings)).toBeGreaterThanOrEqual(Math.max(...activities) + 2);
});

test('S255-classic-live: a heading whose rows are over is filled like an activity that is over', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'S255-classic-live', 'grid');
  const fill = (title: string) =>
    page
      .locator('tbody tr[data-progress="past"] td', { hasText: title })
      .evaluate((cell) => getComputedStyle(cell).backgroundColor);
  expect(await fill('Pre-service')).toBe(await fill('Runsheet Huddle'));
});

for (const width of [360, 390]) {
  test(`S255-classic-live at ${width}: Edit Card is inside the card marked as now, on one line with the move buttons`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, 'S255-classic-live');
    const card = page.locator('[id^="card_item_"][data-progress="current"]');
    await expect(card).toBeVisible();
    const edit = card.getByRole('button', { name: 'Edit Card' });
    const boxes = await Promise.all(
      [card.getByTitle('Move up'), card.getByTitle('Move down'), edit].map(async (button) => (await button.boundingBox())!),
    );
    const cardBox = (await card.boundingBox())!;
    expect(boxes[2].x + boxes[2].width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    // One line: each button's middle is level with the others', and each is tall enough to tap.
    const middles = boxes.map((box) => box.y + box.height / 2);
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(2);
    for (const box of boxes) expect(box.height).toBeGreaterThanOrEqual(40);
  });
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
