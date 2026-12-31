import { expect, test, type Locator, type Page } from 'playwright/test';

/**
 * Issue 251, add-song: Add song sits on the right of its activity's start-time line, out of the flow, so no row changes
 * height. Where it is shown it covers neither the start time, nor the pencil or day tag, nor the drag grip, nor the title
 * box below. Shown: from 900px the plus and the word; under 900px the note with the plus; at text size 1 the plus alone;
 * at text size 2 and 3 none under 900px. Run with tests/song-key-251/playwright.config.ts.
 */

const TABLE = '/dev/v3/S251-table';
const VIEWER = '/dev/v3/R301-view-only-person-table';
const ROWS = 'tbody tr';
const PIN = { name: 'Pin the Activity column' };
const WIDTHS = [340, 360, 390, 600, 820, 899, 900, 1440] as const;
/** '' is normal text: no data-tc-size attribute. */
const SIZES = ['', '1', '2', '3'] as const;

type Box = { x: number; y: number; width: number; height: number };

/** The rows with an Add song button: the S251 table's first row, with the prep pencil, is among them. */
const withAdd = (page: Page) => page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') });
/** The first songless row without the prep pencil: a phone hides the button on the pencil row, so its box is null there. */
const songless = (page: Page) => withAdd(page).filter({ hasNot: page.locator('.v3-prep-pencil-tbl') }).first();
/** The row whose start time has the prep pencil and its day tag. */
const pencilRow = (page: Page) => withAdd(page).filter({ has: page.locator('.v3-prep-pencil-tbl') }).first();
const titleOf = (row: Locator) => row.locator('th').first();
const opacity = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).opacity);
const displayOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).display);
const heights = (page: Page) => page.locator(ROWS).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
/** What is seen of the start-time line: each text run (the clock, the day tag) and each icon (the pencil), not the full-width pencil button. */
const timeBoxes = (row: Locator): Promise<Box[]> =>
  row.locator('.tc-act-time').evaluateAll((els) =>
    els.flatMap((el) => {
      const boxes: { x: number; y: number; width: number; height: number }[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        if (!(node.textContent ?? '').trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of Array.from(range.getClientRects())) boxes.push({ x: r.x, y: r.y, width: r.width, height: r.height });
      }
      for (const svg of Array.from(el.querySelectorAll('svg'))) {
        const r = svg.getBoundingClientRect();
        boxes.push({ x: r.x, y: r.y, width: r.width, height: r.height });
      }
      return boxes;
    }),
  );
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const setDisplay = (page: Page, value: string) =>
  page.locator('.v3-bk-song-add').evaluateAll((els, v) => els.forEach((el) => ((el as HTMLElement).style.display = v)), value);
/** Opens the table at a text size, as a device with that stored size does: the size is in localStorage before the page loads. */
async function openTable(page: Page, size = '') {
  await page.addInitScript(
    ([key, value]) => {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    },
    ['runsheet.typeControls.v1', size ? JSON.stringify({ v: 2, size: Number(size) }) : ''],
  );
  await page.goto(TABLE, { timeout: 240_000 });
  await withAdd(page).first().waitFor({ state: 'attached', timeout: 240_000 });
  // React has mounted and attached its handlers when a title cell carries its props; under 360px the table is also tagged tiny.
  await page.waitForFunction(() => {
    const th = document.querySelector('.v3-bk-grid tbody th[data-cell]');
    return Boolean(th) && Object.keys(th as object).some((key) => key.startsWith('__reactProps'));
  });
  if ((page.viewportSize()?.width ?? 1440) < 360) await page.waitForSelector('.v3-ws-bulk[data-tiny]');
  await page.mouse.move(1, 1);
}

/** One row: a shown button clears the start time and its pencil and day tag, the grip and the title box below. True when shown. */
async function checkRow(row: Locator, label: string): Promise<boolean> {
  const add = row.locator('.v3-bk-song-add');
  if ((await add.count()) === 0 || (await displayOf(add)) === 'none') return false;
  const box = (await add.boundingBox())!;
  for (const time of await timeBoxes(row)) expect(overlaps(box, time), label + ' start time').toBe(false);
  const grip = row.locator('.v3-bk-grip');
  if (await grip.count()) expect(overlaps(box, (await grip.boundingBox())!), label + ' grip').toBe(false);
  const title = (await row.locator('textarea').first().boundingBox())!;
  expect(box.y + box.height, label + ' button bottom').toBeLessThanOrEqual(title.y + 0.5);
  return true;
}

/** Every row with a button, pencil row included. Returns how many buttons were shown. */
async function expectClear(page: Page, label: string): Promise<number> {
  const rows = withAdd(page);
  const count = await rows.count();
  expect(count, label + ' rows with a button').toBeGreaterThan(0);
  let shown = 0;
  for (let i = 0; i < count; i += 1) if (await checkRow(rows.nth(i), label + ' row ' + (i + 1))) shown += 1;
  return shown;
}

/** Whether a songless row's button is expected at this width and text size. */
const songlessShown = (width: number, size: string) => width >= 360 && (width >= 900 || (size !== '2' && size !== '3'));

for (const width of WIDTHS) {
  test.describe(`Add song at ${width}px`, () => {
    test.use({ viewport: { width, height: width < 600 ? 844 : 900 } });

    test('every text size: a row with a button clears the start time, the pencil, the grip and the title box, and the rows shown match the contract', async ({ page }) => {
      for (const size of SIZES) {
        await openTable(page, size);
        const label = `${width}px size ${size || 'normal'}`;
        const shown = await expectClear(page, label);
        expect(shown > 0, label + ' any button').toBe(songlessShown(width, size));
        const pencil = await checkRow(pencilRow(page), label + ' pencil row');
        expect(pencil, label + ' day-tag row shown').toBe(false);
        const song = await checkRow(songless(page), label + ' songless row');
        expect(song, label + ' songless row shown').toBe(songlessShown(width, size));
      }
    });

    test('the widest start time, 12:58 PM, clears the button at normal and size 1', async ({ page }) => {
      for (const size of ['', '1'] as const) {
        await openTable(page, size);
        const row = songless(page);
        await row.locator('.tc-act-time').evaluate((el) => {
          const text = el.firstChild;
          if (text) text.textContent = '12:58 PM';
        });
        expect(await checkRow(row, `12:58 PM ${width}px size ${size || 'normal'}`), 'shown').toBe(songlessShown(width, size));
      }
    });

    test('at large text, a phone shows no button', async ({ page }) => {
      await openTable(page, '3');
      const shown = await expectClear(page, 'large ' + width);
      if (width < 900) expect(shown).toBe(0);
    });

    if (width === 390 || width === 1440) {
      test('no row changes height whether the button is shown or display: none', async ({ page }) => {
        await openTable(page);
        const shown = await heights(page);
        await setDisplay(page, 'none');
        const hidden = await heights(page);
        await setDisplay(page, '');
        expect(shown.length).toBeGreaterThan(1);
        expect(hidden).toEqual(shown);
      });

      test('unpinned: where shown, it clears the start time, the grip and the title box', async ({ page }) => {
        await openTable(page);
        await page.getByRole('button', PIN).click();
        await expect(page.locator('.v3-bk-grid[data-free]')).toHaveCount(1);
        expect(await expectClear(page, 'unpinned ' + width)).toBeGreaterThan(0);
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
        await titleOf(row).click();
        await expect(titleOf(row)).toHaveAttribute('data-selected', '');
        expect(await opacity(add)).toBe('1');
        expect(await heights(page)).toEqual(before);
      });
    }

    if (width === 340) {
      test('340px: no button anywhere', async ({ page }) => {
        await openTable(page);
        expect(await withAdd(page).locator('.v3-bk-song-add').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length)).toBe(0);
      });
    }

    if (width >= 360 && width < 900) {
      test(`under 900px the note with the plus, never the word: ${width}px`, async ({ page }) => {
        await openTable(page);
        const add = songless(page).locator('.v3-bk-song-add');
        await expect(add).toHaveAttribute('aria-label', /^Add song to /);
        expect(await displayOf(add.locator('.v3-bk-song-add-note'))).toBe('block');
        expect(await displayOf(add.locator('.v3-bk-song-add-t'))).toBe('none');
      });
    }

    if (width >= 900) {
      test(`from 900px the word Song with the plus: ${width}px`, async ({ page }) => {
        await openTable(page);
        const add = songless(page).locator('.v3-bk-song-add');
        await expect(add.locator('.v3-bk-song-add-t')).toHaveText('Song');
        expect(await displayOf(add.locator('.v3-bk-song-add-note'))).toBe('none');
        expect(await add.locator('.v3-bk-song-add-t').isVisible()).toBe(true);
      });
    }
  });
}

test.describe('The rows with the prep pencil', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the day-tag row shows no button, and Tab from its title goes to the next cell', async ({ page }) => {
    await openTable(page);
    const row = pencilRow(page);
    await expect(row.locator('.v3-prep-day-tag').first()).toBeVisible();
    expect(await displayOf(row.locator('.v3-bk-song-add'))).toBe('none');
    await titleOf(row).click();
    await expect(titleOf(row)).toHaveAttribute('data-selected', '');
    await page.keyboard.press('Tab');
    await expect(titleOf(row)).not.toHaveAttribute('data-selected', '');
    await expect(row.locator('td').first()).toHaveAttribute('data-selected', '');
  });

  for (const width of [390, 899, 900, 1440] as const) {
    test(`the pencil-only row, day tag removed, at ${width}px: ${width >= 900 ? 'shown and clear at normal and size 1, none at 2 and 3' : 'no button at any text size'}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      for (const size of SIZES) {
        await openTable(page, size);
        await page.evaluate(() => document.querySelectorAll('.v3-prep-day-tag').forEach((el) => el.remove()));
        const shown = await checkRow(pencilRow(page), `pencil-only ${width}px size ${size || 'normal'}`);
        expect(shown, `pencil-only ${width}px size ${size || 'normal'} shown`).toBe(width >= 900 && size !== '2' && size !== '3');
      }
    });
  }
});

test.describe('Phone, large text, Tab', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('at 390 and large text, Tab from the selected title stays in the table', async ({ page }) => {
    await openTable(page, '3');
    const row = songless(page);
    await titleOf(row).click();
    await expect(titleOf(row)).toHaveAttribute('data-selected', '');
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return { inGrid: Boolean(active?.closest('.v3-bk-grid')), cell: active?.getAttribute('data-cell') ?? null };
    });
    expect(focus.inGrid).toBe(true);
    expect(focus.cell).not.toBeNull();
  });
});

test.describe('Touch screen', () => {
  for (const width of [340, 360, 390] as const) {
    test.describe(`${width}px`, () => {
      test.use({ hasTouch: true, isMobile: true, viewport: { width, height: 844 } });

      test('a shown Add song ends where the title box begins, on the selected row only, and clears the start time and the grip', async ({ page }) => {
        await openTable(page);
        const row = songless(page);
        const add = row.locator('.v3-bk-song-add');
        await expect(add).toHaveCSS('opacity', '0');
        await titleOf(row).tap({ position: { x: 4, y: 4 } });
        if (width === 340) {
          expect(await displayOf(add)).toBe('none');
          return;
        }
        await expect(add).toHaveCSS('opacity', '1');
        const box = (await add.boundingBox())!;
        const rowBox = (await row.boundingBox())!;
        const title = (await row.locator('textarea').first().boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(rowBox.y);
        expect(box.y + box.height).toBeLessThanOrEqual(title.y + 0.5);
        for (const time of await timeBoxes(row)) expect(overlaps(box, time)).toBe(false);
        const grip = row.locator('.v3-bk-grip');
        if (await grip.count()) expect(overlaps(box, (await grip.boundingBox())!)).toBe(false);
      });

      test('every song line is at least 44px tall', async ({ page }) => {
        await openTable(page);
        const songs = await page.locator('button.v3-bk-song').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
        expect(songs.length).toBeGreaterThan(0);
        for (const height of songs) expect(height).toBeGreaterThanOrEqual(44);
      });

      test('a long song name flows as text: no word broken, its space before the key, and the row grows no more than the line needs', async ({ page }) => {
        await openTable(page);
        const row = page.locator(ROWS).filter({ has: page.locator('button.v3-bk-song .v3-bk-song-t', { hasText: 'Glass River Hymn' }) }).first();
        const song = row.locator('button.v3-bk-song');
        await expect(song).toContainText('Original key G');
        await expect(song).toHaveCSS('min-height', '44px');

        const text = await song.evaluate((button) => {
          const name = button.querySelector('.v3-bk-song-t') as HTMLElement;
          const key = button.querySelector('.v3-bk-song-k') as HTMLElement;
          const broken: string[] = [];
          const walker = document.createTreeWalker(name, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            const re = /\S+/g;
            for (let m = re.exec(node.textContent ?? ''); m; m = re.exec(node.textContent ?? '')) {
              const range = document.createRange();
              range.setStart(node, m.index);
              range.setEnd(node, m.index + m[0].length);
              if (range.getClientRects().length !== 1) broken.push(m[0]);
            }
          }
          const rect = name.getBoundingClientRect();
          return { broken, spaceBefore: key.previousSibling?.textContent ?? '', keyText: key.textContent, nameWidth: rect.width, buttonWidth: button.getBoundingClientRect().width };
        });
        expect(text.broken).toEqual([]);
        expect(text.spaceBefore).toBe(' ');
        expect(text.keyText).toBe('Original key G');
        expect(text.nameWidth).toBeGreaterThan(text.buttonWidth * 0.5);

        const withMin = await row.evaluate((el) => el.getBoundingClientRect().height);
        const natural = await song.evaluate((el) => {
          const button = el as HTMLElement;
          button.style.minHeight = '0';
          return button.getBoundingClientRect().height;
        });
        const withoutMin = await row.evaluate((el) => el.getBoundingClientRect().height);
        await song.evaluate((el) => ((el as HTMLElement).style.minHeight = ''));
        expect(withMin - withoutMin).toBeLessThanOrEqual(Math.max(0, 44 - natural) + 0.5);
      });
    });
  }
});

test.describe('Add song keys and look', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Tab from the selected title reaches Add song; Enter opens the picker with the search ready; Escape hands back', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    await titleOf(row).click();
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
    await titleOf(row).click();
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
    await titleOf(row).click();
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
