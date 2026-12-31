import { expect, test, type Locator, type Page } from 'playwright/test';

/**
 * Issue 251, add-song: an activity with no song shows Add song where its song line would be. Seen on the row under the
 * mouse and on the selected row (on a touch screen, the selected row only). Showing it moves no row. Run with
 * tests/song-key-251/playwright.config.ts.
 */

const TABLE = '/dev/v3/S251-table';
const VIEWER = '/dev/v3/R301-view-only-person-table';
const ROWS = 'tbody tr';

/** The first activity with no song: its Add song line is the one under test. */
const songless = (page: Page) => page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') }).first();
const titleOf = (row: Locator) => row.locator('th').first();
const opacity = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).opacity);
const heights = (page: Page) => page.locator(ROWS).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
const tops = (page: Page) => page.locator(ROWS).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));

async function openTable(page: Page) {
  await page.goto(TABLE, { timeout: 240_000 });
  await songless(page).waitFor({ timeout: 240_000 });
  await page.mouse.move(1, 1);
}

test.describe('Add song in the Table', () => {
  test('showing Add song moves no row', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    const before = { heights: await heights(page), tops: await tops(page) };
    expect(await opacity(add)).toBe('0');

    await row.hover();
    expect(await opacity(add)).toBe('1');
    expect(await heights(page)).toEqual(before.heights);
    expect(await tops(page)).toEqual(before.tops);

    await page.mouse.move(1, 1);
    await titleOf(row).click({ position: { x: 4, y: 4 } });
    await expect(titleOf(row)).toHaveAttribute('data-selected', '');
    expect(await opacity(add)).toBe('1');
    expect(await heights(page)).toEqual(before.heights);
    expect(await tops(page)).toEqual(before.tops);
  });

  test('Tab from the selected title reaches Add song; Enter opens the picker with the search ready; Escape hands back', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    await titleOf(row).click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Tab');
    await expect(add).toBeFocused();

    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: /^Song, / });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByPlaceholder('Search by title')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(titleOf(row)).toHaveAttribute('data-selected', '');
  });

  test('Shift+Tab goes back to the title, and the arrows move the selection from Add song', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    await titleOf(row).click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(titleOf(row)).toBeFocused();

    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowDown');
    const next = page.locator(ROWS).nth((await row.evaluate((el) => Array.from(el.parentElement!.children).indexOf(el))) + 1);
    await expect(titleOf(next)).toHaveAttribute('data-selected', '');
  });

  test('a focused Add song line has a visible ring, and a pointer cursor with a mouse', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    await row.hover();
    await expect(add).toHaveCSS('cursor', 'pointer');
    await titleOf(row).click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Tab');
    await expect(add).toBeFocused();
    await expect(add).toHaveCSS('outline-style', 'solid');
    await expect(add).toHaveCSS('outline-width', '2px');
  });

  test('a viewer has no Add song line', async ({ page }) => {
    await page.goto(VIEWER, { timeout: 240_000 });
    await page.locator(ROWS).first().waitFor({ timeout: 240_000 });
    await expect(page.locator('.v3-bk-song-add')).toHaveCount(0);
  });
});

test.describe('Add song on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('the target is 44px tall, and Add song shows on the selected row only', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    const other = page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') }).nth(1);
    await titleOf(row).tap({ position: { x: 4, y: 4 } });
    await expect(add).toHaveCSS('opacity', '1');
    await expect(other.locator('.v3-bk-song-add')).toHaveCSS('opacity', '0');
    expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    const withSong = page.locator(ROWS).filter({ has: page.locator('button.v3-bk-song .v3-bk-song-t') }).first();
    expect((await withSong.locator('button.v3-bk-song').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
});
