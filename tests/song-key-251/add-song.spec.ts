import { expect, test, type Locator, type Page } from 'playwright/test';

/**
 * Issue 251, add-song: Add song sits on the right of its activity's start-time line, out of the flow, so no row changes
 * height. Where it is shown it covers neither the start time, nor the pencil or day tag beside it, nor the drag grip, nor
 * the title box below. On a phone, and at large text, it is not shown where there is no room. Run with
 * tests/song-key-251/playwright.config.ts.
 */

const TABLE = '/dev/v3/S251-table';
const VIEWER = '/dev/v3/R301-view-only-person-table';
const ROWS = 'tbody tr';
const PIN = { name: 'Pin the Activity column' };
const WIDTHS = [360, 390, 820, 1440] as const;

type Box = { x: number; y: number; width: number; height: number };

/** The first activity with no song: its Add song button is the one under test. */
const songless = (page: Page) => page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') }).first();
const songlessRows = (page: Page) => page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') });
const titleOf = (row: Locator) => row.locator('th').first();
const opacity = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).opacity);
const displayOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).display);
const heights = (page: Page) => page.locator(ROWS).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
/** The boxes of the start-time text, its pencil and day tag: each fragment of the line, not the full-width block. */
const timeBoxes = (row: Locator): Promise<Box[]> =>
  row.locator('.tc-act-time').evaluateAll((els) =>
    els.flatMap((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
    }),
  );
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const setDisplay = (page: Page, value: string) =>
  page.locator('.v3-bk-song-add').evaluateAll((els, v) => els.forEach((el) => ((el as HTMLElement).style.display = v)), value);

async function openTable(page: Page, size?: '2' | '3') {
  await page.goto(TABLE, { timeout: 240_000 });
  await songless(page).waitFor({ timeout: 240_000 });
  if (size) await page.evaluate((s) => document.documentElement.setAttribute('data-tc-size', s), size);
  await page.mouse.move(1, 1);
}

/**
 * Every songless row. A shown button clears the start time, the pencil and day tag, the grip and the title box below;
 * a row with no room shows no button. Returns how many buttons were shown.
 */
async function expectClear(page: Page, label: string): Promise<number> {
  const rows = songlessRows(page);
  const count = await rows.count();
  expect(count, label + ' songless rows').toBeGreaterThan(0);
  let shown = 0;
  for (let i = 0; i < count; i += 1) {
    const row = rows.nth(i);
    const add = row.locator('.v3-bk-song-add');
    if ((await displayOf(add)) === 'none') continue;
    shown += 1;
    const box = (await add.boundingBox())!;
    for (const time of await timeBoxes(row)) expect(overlaps(box, time), label + ' row ' + (i + 1) + ' start time').toBe(false);
    const grip = row.locator('.v3-bk-grip');
    if (await grip.count()) expect(overlaps(box, (await grip.boundingBox())!), label + ' row ' + (i + 1) + ' grip').toBe(false);
    const title = (await row.locator('textarea').first().boundingBox())!;
    expect(box.y + box.height, label + ' row ' + (i + 1) + ' button bottom').toBeLessThanOrEqual(title.y + 0.5);
  }
  return shown;
}

for (const width of WIDTHS) {
  test.describe(`Add song at ${width}px`, () => {
    test.use({ viewport: { width, height: width < 600 ? 844 : 900 } });

    test('no row changes height whether the button is shown or display: none', async ({ page }) => {
      await openTable(page);
      const shown = await heights(page);
      await setDisplay(page, 'none');
      const hidden = await heights(page);
      await setDisplay(page, '');
      expect(shown.length).toBeGreaterThan(1);
      expect(hidden).toEqual(shown);
    });

    test('where shown, the button clears the start time, the grip and the title box, pinned', async ({ page }) => {
      await openTable(page);
      expect(await expectClear(page, 'pinned ' + width)).toBeGreaterThan(0);
    });

    test('where shown, the button clears the start time and the grip, unpinned', async ({ page }) => {
      await openTable(page);
      await page.getByRole('button', PIN).click();
      await expect(page.locator('.v3-bk-grid[data-free]')).toHaveCount(1);
      expect(await expectClear(page, 'unpinned ' + width)).toBeGreaterThan(0);
      const shown = await heights(page);
      await setDisplay(page, 'none');
      expect(await heights(page)).toEqual(shown);
      await setDisplay(page, '');
    });

    test(`at large text, where shown, it clears the start time: ${width}px`, async ({ page }) => {
      await openTable(page, '3');
      await expectClear(page, 'large text ' + width);
    });

    test('hover and selection show it, and move no row', async ({ page }) => {
      await openTable(page);
      const row = songless(page);
      const add = row.locator('.v3-bk-song-add');
      const before = await heights(page);
      expect(await opacity(add)).toBe('0');

      await row.hover();
      expect(await opacity(add)).toBe('1');
      expect(await heights(page)).toEqual(before);

      await page.mouse.move(1, 1);
      await titleOf(row).click({ position: { x: 4, y: 4 } });
      await expect(titleOf(row)).toHaveAttribute('data-selected', '');
      expect(await opacity(add)).toBe('1');
      expect(await heights(page)).toEqual(before);
    });

    test(`shows ${width < 361 ? 'the plus alone' : width < 600 ? 'the music note with the plus' : 'the word Song with the plus'}`, async ({ page }) => {
      await openTable(page);
      const add = songless(page).locator('.v3-bk-song-add');
      const note = add.locator('.v3-bk-song-add-note');
      const word = add.locator('.v3-bk-song-add-t');
      await expect(add).toHaveAttribute('aria-label', /^Add song to /);
      if (width < 361) {
        expect(await displayOf(note)).toBe('none');
        expect(await displayOf(word)).toBe('none');
      } else if (width < 600) {
        expect(await displayOf(note)).not.toBe('none');
        expect(await displayOf(word)).toBe('none');
      } else {
        expect(await displayOf(note)).toBe('none');
        await expect(word).toHaveText('Song');
        expect(await word.isVisible()).toBe(true);
      }
    });
  });
}

test.describe('Add song keys and look', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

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
    await expect(titleOf(row.locator('xpath=following-sibling::tr[1]'))).toHaveAttribute('data-selected', '');
  });

  test('a focused Add song has a visible ring, and a pointer cursor with a mouse', async ({ page }) => {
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

  test('a viewer has no Add song', async ({ page }) => {
    await page.goto(VIEWER, { timeout: 240_000 });
    await page.locator(ROWS).first().waitFor({ timeout: 240_000 });
    await expect(page.locator('.v3-bk-song-add')).toHaveCount(0);
  });
});

test.describe('Touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('Add song ends where the title box begins, on the selected row only, and clears the start time and the grip', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    const other = songlessRows(page).nth(1);
    await expect(add).toHaveCSS('opacity', '0');
    await titleOf(row).tap({ position: { x: 4, y: 4 } });
    await expect(add).toHaveCSS('opacity', '1');
    await expect(other.locator('.v3-bk-song-add')).toHaveCSS('opacity', '0');

    const box = (await add.boundingBox())!;
    const rowBox = (await row.boundingBox())!;
    const title = (await row.locator('textarea').first().boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(44);
    expect(box.y).toBeGreaterThanOrEqual(rowBox.y);
    expect(box.y + box.height).toBeLessThanOrEqual(title.y + 0.5);
    for (const time of await timeBoxes(row)) expect(overlaps(box, time)).toBe(false);
    const grip = row.locator('.v3-bk-grip');
    if (await grip.count()) expect(overlaps(box, (await grip.boundingBox())!)).toBe(false);
  });

  test('a long song name and its key flow as text, and the line is 44px tall', async ({ page }) => {
    await openTable(page);
    const row = page.locator(ROWS).filter({ has: page.locator('button.v3-bk-song .v3-bk-song-t', { hasText: 'Glass River Hymn' }) }).first();
    const song = row.locator('button.v3-bk-song');
    await expect(song).toContainText('Original key G');
    const box = (await song.boundingBox())!;
    const name = (await song.locator('.v3-bk-song-t').boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(name.width).toBeGreaterThan(box.width * 0.5);
    expect(name.height).toBeLessThanOrEqual(2 * 13 * 1.3 + 4);
  });
});
