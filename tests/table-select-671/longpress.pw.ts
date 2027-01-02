import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { blockMenu, cell, centre, dot, dragDot, holds, marked, press, ready, saveBar, useCleanPages } from './helpers';

/**
 * Issue 671: a finger held inside a range keeps the range and opens its options, however long it is held. Real touch
 * events through CDP, which only Chromium has: Playwright's WebKit cannot send a held touch, and no iPhone ran this.
 */

const { open, table } = useCleanPages();
const VIEWER = '/dev/v3/S670-viewer?view=bulk';
/** Duration and People of Fast Songs, MC1 and Slow Songs. */
const RANGE = ['5:1', '5:2', '6:1', '6:2', '7:1', '7:2'];

type Point = { x: number; y: number };

/** A finger put down on a point, held and lifted; then the time the browser takes to send what follows a lift. */
async function heldFinger(page: Page, point: Point, ms: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(600);
}

/** The range, made as a person makes it: a tap, then the corner dot drawn to the far cell. */
async function ranged(page: Page) {
  // The range stands high in the table: a dot drawn near the bottom edge scrolls the table on.
  await page.locator('.v3-bk-wrap').evaluate((el) => {
    const top = el.querySelector('[data-cell="5:0"]')!.getBoundingClientRect().top;
    el.scrollBy(0, top - el.querySelector('thead th')!.getBoundingClientRect().bottom - 4);
  });
  await cell(page, '5:1').tap({ position: { x: 8, y: 8 } });
  await dragDot(page, 'chromium', 'end', '7:2');
  await expect(marked(page)).toHaveCount(6);
}

const words = (page: Page) => Promise.all(RANGE.map(async (at) => (await holds(page, at)).trim()));

/** The range stands, its options are open and count it, Clear empties all of it, and one Undo gives all back. */
async function optionsActOnTheRange(page: Page) {
  await expect(marked(page)).toHaveCount(6);
  await expect(blockMenu(page)).toHaveAccessibleName('6 selected cells');
  const before = await words(page);
  await blockMenu(page).getByRole('button', { name: 'Clear contents', exact: true }).tap();
  for (const at of ['5:1', '6:1', '7:1']) await expect.poll(() => holds(page, at)).toMatch(/^0 /);
  for (const at of ['5:2', '6:2', '7:2']) await expect(cell(page, at)).toContainText('–');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => words(page)).toEqual(before);
  await expect(saveBar(page).filter({ hasText: /\S/ })).toHaveCount(0);
}

const dotAt = async (page: Page, by: number): Promise<Point> => {
  const circle = (await dot(page, 'end').boundingBox())!;
  return { x: circle.x + 7 - by, y: circle.y + 7 - by };
};

const HOLDS: Array<[name: string, ms: number, point: (page: Page) => Promise<Point>]> = [
  ['a: 0.6 s inside', 600, (page) => centre(page, '6:2')],
  ['b: 2 s inside', 2000, (page) => centre(page, '6:2')],
  ['c: 4 s inside', 4000, (page) => centre(page, '6:2')],
  ['d: 2 s on the cell the range starts from', 2000, (page) => centre(page, '5:1')],
  ['e: 2 s on another cell inside', 2000, (page) => centre(page, '7:1')],
  ['f: 2 s on a cell just outside the corner dot\'s 44px target', 2000, (page) => dotAt(page, 27)],
];

test.describe('a held finger at 390', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', "Playwright's WebKit cannot send a held touch.");

  for (const [name, ms, point] of HOLDS) {
    test(name, async ({ browser, baseURL }) => {
      const page = await table(browser, baseURL, 390, { touch: true });
      await ready(page);
      await ranged(page);
      await heldFinger(page, await point(page), ms);
      // The picture of the run: the range with its options open after a 2 s hold and lift.
      const pictures = process.env.PICTURES_DIR;
      if (pictures && name.startsWith('b:')) {
        await expect(blockMenu(page)).toHaveAccessibleName('6 selected cells');
        await page.screenshot({ path: path.resolve(__dirname, '../..', pictures, 'longpress-range-390.png'), style: 'nextjs-portal { display: none !important }' });
      }
      await optionsActOnTheRange(page);
    });
  }

  test('f: 2 s under the corner dot\'s target keeps the range', async ({ browser, baseURL }) => {
    const page = await table(browser, baseURL, 390, { touch: true });
    await ready(page);
    await ranged(page);
    await heldFinger(page, await dotAt(page, 16), 2000);
    await expect(marked(page)).toHaveCount(6);
  });

  test('g: 2 s outside the range selects that one cell and opens its own menu', async ({ browser, baseURL }) => {
    const page = await table(browser, baseURL, 390, { touch: true });
    await ready(page);
    await ranged(page);
    // The phone's own text selection is off on the cells of the range alone.
    await expect(cell(page, '6:2')).toHaveCSS('user-select', 'none');
    await expect(cell(page, '8:2')).not.toHaveCSS('user-select', 'none');
    await heldFinger(page, await centre(page, '8:2'), 2000);
    await expect(marked(page)).toHaveCount(0);
    await expect(cell(page, '8:2')).toHaveAttribute('data-selected', '');
    await expect(page.getByRole('group', { name: 'People cell and row actions for MC2' })).toBeVisible();
  });

  test('i: someone who may only read keeps the range and gets Copy alone', async ({ browser, baseURL }) => {
    const page = await open(browser, baseURL, 390, { touch: true, path: VIEWER });
    if (!(await page.locator('.v3-bk-grid').isVisible())) await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(cell(page, '0:0')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await ranged(page);
    await heldFinger(page, await centre(page, '6:2'), 2000);
    await expect(marked(page)).toHaveCount(6);
    await expect(blockMenu(page)).toHaveAccessibleName('Selected cells');
    await expect(blockMenu(page).getByRole('button')).toHaveText(['Copy']);
  });
});

test('h: a right click inside a range keeps it and opens its menu, outside selects that cell', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  await ready(page);
  await press(page, '5:1');
  await press(page, '7:2', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(6);
  await cell(page, '6:2').click({ button: 'right' });
  await expect(blockMenu(page)).toHaveAccessibleName('6 selected cells');
  await expect(marked(page)).toHaveCount(6);
  await page.keyboard.press('Escape');
  await cell(page, '8:2').click({ button: 'right' });
  await expect(page.getByRole('group', { name: 'People cell and row actions for MC2' })).toBeVisible();
  await expect(marked(page)).toHaveCount(0);
});
