import { expect, test, type Page } from 'playwright/test';
import { blockMenu, cell, marked, press, ready, room, saveBar, sideways, useCleanPages } from './helpers';

/**
 * Issue 671 beside issue 740: the Table's bar is Undo and Redo, the day's tabs, then the format tools of an open cell
 * (the tabs first on a phone). A block lives with it: its own menu and keys format it, the bar's Undo and Redo reach
 * it, no tab moves and the table keeps its room.
 */

const { table } = useCleanPages();

const bar = (page: Page) => page.locator('.v3-wsbar');
const button = (page: Page, name: 'Undo' | 'Redo') => bar(page).getByRole('button', { name, exact: true });
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Services of this day' });
const formatBox = (page: Page) => page.locator('.v3-wsbar-tools[data-part="format"]');
/** Where the strip and each tab stand in the bar, and how big each tab is. */
const edges = (page: Page) =>
  tabs(page).evaluate((nav) => {
    const top = document.querySelector('.v3-wsbar')!.getBoundingClientRect().y;
    return [nav, ...nav.querySelectorAll('.v3-day-tab')].map((el) => {
      const box = el.getBoundingClientRect();
      // From the bar's top: the header follows the table's scroll by a pixel. The strip's own width is left out: on a
      // phone it gives room to Redo, while its tabs hold theirs.
      return [box.x, box.y - top, el === nav ? 0 : box.width, box.height].map(Math.round);
    });
  });
/** How tall the bar is, and where the table starts under it. */
const bands = (page: Page) =>
  page.evaluate(() =>
    [document.querySelector('.v3-wsbar')!.getBoundingClientRect().height, document.querySelector('.v3-bk-wrap')!.getBoundingClientRect().top].map(Math.round),
  );
const atRest = async (page: Page) => {
  await page.locator('.v3-bk-wrap').evaluate((el) => el.scrollTo(0, 0));
  return room(page);
};
/** Two text cells of MC1, side by side, as they are drawn. */
const CELLS = ['6:3', '6:4'];
const words = (page: Page) => Promise.all(CELLS.map((at) => cell(page, at).locator('.v3-bk-view').innerHTML()));

for (const width of [390, 820, 1440]) {
  test(width + ": a block is formatted and taken back from the bar, and no tab moves", async ({ browser, baseURL }) => {
    const page = await table(browser, baseURL, width, { touch: width < 900 });
    await ready(page);
    await expect(cell(page, '8:3').locator('li').first()).toBeVisible();
    await expect(tabs(page)).toBeVisible();
    const still = await edges(page);
    const rest = await atRest(page);
    const banded = await bands(page);
    const same = async (when: string) => {
      expect(await bands(page), when).toEqual(banded);
      expect(await edges(page), when).toEqual(still);
      expect(await sideways(page), when).toBeLessThanOrEqual(0);
    };
    const plain = await words(page);
    expect(plain.join()).not.toMatch(/<(em|strong)>/);
    const every = async (tag: 'em' | 'strong', there: boolean) => {
      for (const at of CELLS) await expect(cell(page, at).locator('.v3-bk-view ' + tag)).toHaveCount(there ? 1 : 0);
    };

    await press(page, '6:3');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(marked(page)).toHaveCount(2);
    // No cell is open: the bar has no format tools, the block's menu has them.
    await expect(formatBox(page)).toHaveCount(0);
    await same('a block');

    await page.keyboard.press('Shift+F10');
    await blockMenu(page).getByRole('button', { name: 'Italic' }).click();
    await every('em', true);
    await expect(saveBar(page)).toContainText('change');
    await same('formatted from the block menu, with the Save bar up');
    await page.keyboard.press('Escape');
    await expect(blockMenu(page)).toHaveCount(0);
    const italic = await words(page);
    await page.keyboard.press('ControlOrMeta+b');
    await every('strong', true);
    const both = await words(page);
    await same('formatted by key');

    await button(page, 'Undo').click();
    await expect.poll(() => words(page)).toEqual(italic);
    await same('after one Undo');
    await button(page, 'Undo').click();
    await expect.poll(() => words(page)).toEqual(plain);
    await expect(saveBar(page).filter({ hasText: /\S/ })).toHaveCount(0);
    await same('nothing left to save');
    expect(await atRest(page)).toEqual(rest);
    await button(page, 'Redo').click();
    await expect.poll(() => words(page)).toEqual(italic);
    await button(page, 'Redo').click();
    await expect.poll(() => words(page)).toEqual(both);
    await expect(saveBar(page)).toContainText('change');
    await same('after Redo');

    // A cell opened from a block: the block ends, and the bar's format tools come after the tabs.
    // A second press on this cell within 500 ms is a double tap, which opens it; and the block's touch dot lies over its
    // corner. So wait past the one and press clear of the other.
    await page.waitForTimeout(600);
    await press(page, '6:3', { position: { x: 40, y: 8 } });
    await page.keyboard.press('Shift+ArrowRight');
    await expect(marked(page)).toHaveCount(2);
    await page.keyboard.press('F2');
    await expect(marked(page)).toHaveCount(0);
    await expect(formatBox(page)).toBeVisible();
    await same('a cell open');
    await page.keyboard.press('Escape');
    await expect(formatBox(page)).toHaveCount(0);
    await same('the cell closed');
  });
}
