import { mkdirSync } from 'fs';
import path from 'path';
import { expect, test, type Locator, type Page } from 'playwright/test';
import { blockMenu, cell, dragDot, hold, marked, ready, useCleanPages } from '../table-select-671/helpers';

/**
 * Runsheet 756: the one-cell menu, the several-cell menu, the one-row question and the three-row question, each on a
 * phone with touch and on a desktop, checked before each picture is taken. Rows 6 to 8 are MC1, Slow Songs and MC2.
 */

const OUT = path.resolve(__dirname, '../..', '.scratch/756/pictures');
const WIDTHS = [
  { width: 390, height: 844, touch: true },
  { width: 1440, height: 900, touch: false },
];

const { table } = useCleanPages();

const picture = async (page: Page, name: string) => {
  mkdirSync(OUT, { recursive: true });
  // A menu or a question still coming in is no picture of it.
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
  await page.waitForTimeout(400);
  // The app alone: the dev server's own button is no part of it.
  await page.screenshot({ path: path.join(OUT, name + '.png'), style: 'nextjs-portal { display: none !important }' });
};
const cellMenu = (page: Page) => page.getByRole('group', { name: /cell and row actions for/ });
const dialog = (page: Page) => page.getByRole('dialog');
const box = async (target: Locator) => (await target.boundingBox())!;

/** The menu is inside the window, clear of its cell and, on a phone, of the bottom bar. */
async function keepsClear(page: Page, menu: Locator, at: string) {
  await expect(menu).toBeVisible();
  const view = page.viewportSize()!;
  const over = await box(menu);
  const under = await box(cell(page, at));
  expect(over.y).toBeGreaterThanOrEqual(0);
  expect(over.x + over.width).toBeLessThanOrEqual(view.width);
  expect(over.y + over.height).toBeLessThanOrEqual(view.height);
  const apart = over.y >= under.y + under.height || over.y + over.height <= under.y || over.x >= under.x + under.width || over.x + over.width <= under.x;
  expect(apart, 'the menu lies over its cell').toBe(true);
  const bar = page.locator('.v3-tabbar');
  if (await bar.isVisible()) expect(over.y + over.height).toBeLessThanOrEqual((await box(bar)).y);
}

/** The lowest People cell that is wholly in view above whatever lies at the bottom. */
const lowCell = (page: Page) =>
  page.evaluate(() => {
    const floor = Math.min(
      document.querySelector('.v3-bk-wrap')!.getBoundingClientRect().bottom,
      ...[...document.querySelectorAll('.v3-tabbar, .v3-dbar')].map((bar) => bar.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.top),
    );
    const seen = [...document.querySelectorAll<HTMLElement>('.v3-bk-grid [data-cell$=":2"]')].filter((el) => el.getBoundingClientRect().bottom <= floor);
    return seen.at(-1)!.dataset.cell!;
  });

for (const { width, height, touch } of WIDTHS) {
  const size = width + 'x' + height;

  test(`${size}: the menus and the questions`, async ({ browser, baseURL }) => {
    const page = await table(browser, baseURL, width, { touch });
    await ready(page);
    const openAt = async (at: string) => (touch ? hold(page, 'chromium', at) : cell(page, at).click({ button: 'right', position: { x: 8, y: 8 } }));

    // One cell. On the phone a low one, on a page with the bottom bar.
    let at = '6:2';
    if (touch) {
      await expect(page.locator('.v3-tabbar')).toBeVisible();
      at = await lowCell(page);
      expect((await box(cell(page, at))).y).toBeGreaterThan(height / 2);
    }
    await openAt(at);
    const one = cellMenu(page);
    await keepsClear(page, one, at);
    const last = one.getByRole('button', { name: 'Delete row' });
    await expect(one.getByRole('button', { name: 'Clear contents' })).toBeVisible();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await picture(page, `menu-one-cell-${size}`);

    await last.click();
    await expect(dialog(page)).toHaveAccessibleName('Delete this row?');
    await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await picture(page, `question-one-row-${size}`);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(cell(page, at)).toBeFocused();

    // Three rows, brought up under the headings first, clear of the bars: a dot drawn to the foot scrolls the table.
    await page.locator('.v3-bk-wrap').evaluate((el) => {
      const row = el.querySelector('[data-cell="6:0"]')!.getBoundingClientRect().top;
      el.scrollBy(0, row - el.querySelector('thead th')!.getBoundingClientRect().bottom);
    });
    if (touch) {
      await cell(page, '6:1').tap({ position: { x: 8, y: 8 } });
      await dragDot(page, 'chromium', 'end', '8:2');
    } else {
      await cell(page, '6:1').click({ position: { x: 8, y: 8 } });
      await cell(page, '8:2').click({ position: { x: 8, y: 8 }, modifiers: ['Shift'] });
    }
    await expect(marked(page)).toHaveCount(6);
    await openAt('7:2');
    const many = blockMenu(page);
    await keepsClear(page, many, '7:2');
    const remove = many.getByRole('button', { name: 'Delete 3 rows' });
    await expect(many.getByRole('button', { name: 'Clear contents' })).toBeVisible();
    await remove.scrollIntoViewIfNeeded();
    await picture(page, `menu-several-cells-${size}`);

    await remove.click();
    await expect(dialog(page)).toHaveAccessibleName('Delete 3 rows?');
    await expect(dialog(page)).toContainText('MC1, Slow Songs and MC2.');
    await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await picture(page, `question-three-rows-${size}`);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(cell(page, '7:2')).toBeFocused();
    await expect(marked(page)).toHaveCount(6);
  });

  test(`${size}: with the Save bar up, a low cell's menu stays above it`, async ({ browser, baseURL }) => {
    const page = await table(browser, baseURL, width, { touch });
    await ready(page);
    await cell(page, '0:1').click({ position: { x: 8, y: 8 } });
    await page.keyboard.press('Delete');
    await page.keyboard.type('12');
    await page.keyboard.press('Enter');
    await expect(page.locator('.v3-dbar-msg')).toContainText('change');
    const at = await lowCell(page);
    if (touch) await hold(page, 'chromium', at);
    else await cell(page, at).click({ button: 'right', position: { x: 8, y: 8 } });
    const menu = cellMenu(page);
    await keepsClear(page, menu, at);
    const bars = [await box(page.locator('.v3-dbar'))];
    if (await page.locator('.v3-bk-foot').evaluate((el) => getComputedStyle(el).bottom === '0px')) bars.push(await box(page.locator('.v3-bk-foot')));
    const over = await box(menu);
    for (const bar of bars) expect(over.y + over.height).toBeLessThanOrEqual(bar.y);

    // A block's menu, on a low cell too.
    await page.keyboard.press('Escape');
    const beside = at.split(':')[0] + ':1';
    if (touch) {
      // The cell is still selected: its corner dot draws the block.
      await dragDot(page, 'chromium', 'end', beside);
      await expect(marked(page)).not.toHaveCount(0);
      await hold(page, 'chromium', at);
    } else {
      await cell(page, beside).click({ position: { x: 8, y: 8 } });
      await cell(page, at).click({ position: { x: 8, y: 8 }, modifiers: ['Shift'] });
      await cell(page, at).click({ button: 'right', position: { x: 8, y: 8 } });
    }
    const many = blockMenu(page);
    await keepsClear(page, many, at);
    const low = await box(many);
    for (const bar of bars) expect(low.y + low.height).toBeLessThanOrEqual(bar.y);
  });
}

test('1440x900: by keyboard alone, from the menu to the question and back to the table', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  await ready(page);
  await cell(page, '6:2').click({ position: { x: 8, y: 8 } });
  await page.keyboard.press('Shift+F10');
  const menu = cellMenu(page);
  await expect(menu.getByRole('button', { name: 'Cut' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(menu.getByRole('button', { name: 'Delete row' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(menu.getByRole('button', { name: 'Clear contents' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog(page).getByRole('button', { name: 'Delete row' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await expect(cell(page, '7:2')).toBeFocused();
});
