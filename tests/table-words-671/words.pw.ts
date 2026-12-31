import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { WHEEL_CAP, WHEEL_RATE } from '../../src/v3/bulk/zoom/zoomModel';

/** Issue 671, F and H: the small formatting bar beside the selected words. Selections are made with the mouse and the keys. */

const DESKTOP = { width: 1440, height: 900 };
/** The plain table of a service, with nothing opened or selected. */
const TABLE = '/dev/v3/S670-tabs?view=bulk';
const DETAIL = 3;
const LAST_ROW = 12;

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize(DESKTOP);
});
test.afterEach(() => expect(errors).toEqual([]));

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Format the selected words' });
const tool = (page: Page, name: string) => bar(page).getByRole('button', { name, exact: true });
const cellAt = (page: Page, row: number, col: number) => page.locator(`.v3-bk-grid [data-cell="${row}:${col}"]`);
const editorBox = (page: Page) => page.locator('.v3-bk-grid .ProseMirror');
const selectedText = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? '');

async function openTable(page: Page, address = TABLE) {
  await page.goto(address);
  await expect(page.locator('.v3-bk-grid tbody tr[data-row]')).toHaveCount(13);
}

/**
 * ProseMirror looks at the selection again 20ms after its editor is focused, and writes its own back over one it has not
 * read yet. Keys sent with no pause between them hold that timer back until after Shift+Left, which no person can do. A
 * timer queued now with the same delay fires after it, so this returns once that look has happened.
 */
const afterFocusCheck = (page: Page) => page.evaluate(() => new Promise<void>((done) => void setTimeout(done, 20)));

/** Double-clicks a cell and waits until its editor holds the focus and has done with it. */
async function openCell(page: Page, row: number, col: number) {
  await cellAt(page, row, col).dblclick();
  await expect(editorBox(page)).toBeFocused();
  await afterFocusCheck(page);
}

/** The box of the first `chars` characters of the open cell. */
const textBox = (page: Page, chars: number) =>
  editorBox(page).evaluate((el, length) => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, length);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return { left, right, top, bottom };
  }, chars);

/** Drags the mouse over the first `chars` characters; the button is still down when this answers, unless `release`. */
async function drag(page: Page, chars: number, release = true) {
  // The cell has just grown and scrolled into view: wait for the text to stand still.
  await page.waitForTimeout(300);
  const at = await textBox(page, chars);
  const middle = (at.top + at.bottom) / 2;
  await page.mouse.move(at.left + 0.5, middle);
  await page.mouse.down();
  await page.mouse.move(at.right - 0.5, middle, { steps: 6 });
  if (release) await page.mouse.up();
}

/** What is on screen now: the words, the bar and the room between the headings and whatever lies over the bottom. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const wrap = document.querySelector('.v3-bk-wrap')!;
    const box = wrap.getBoundingClientRect();
    const head = wrap.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect();
    const over = [...document.querySelectorAll('.v3-dbar, .v3-bk-foot, .v3-cb-layer, .v3-tabbar')].map((el) => el.getBoundingClientRect()).filter((b) => b.height > 0 && b.top > innerHeight / 2 && b.top < box.bottom);
    const floor = Math.min(box.bottom, ...over.map((b) => b.top));
    const top = Math.max(head.bottom, box.top);
    const selection = window.getSelection();
    const words = selection && selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).getBoundingClientRect() : null;
    const tools = document.querySelector('.v3-wb')?.getBoundingClientRect() ?? null;
    const rows = [...wrap.querySelectorAll('tbody tr[data-row]')].map((el) => el.getBoundingClientRect());
    const plain = (r: DOMRect | null) => r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    return {
      words: plain(words),
      bar: plain(tools),
      room: { top, bottom: floor, left: box.left, right: box.left + wrap.clientWidth },
      height: Math.round(floor - top),
      whole: rows.filter((r) => r.top >= head.bottom - 0.5 && r.bottom <= floor + 0.5).length,
    };
  });

/** The bar is beside the words: 8px away, never over them, inside the table's room, at its own size. */
async function expectBeside(page: Page, side?: 'above' | 'below') {
  await expect(bar(page)).toBeVisible();
  await expect
    .poll(async () => {
      const { words, bar: tools } = await measure(page);
      if (!words || !tools) return null;
      const under = tools.top >= words.top;
      if (side && under !== (side === 'below')) return 'on the other side';
      return Math.round(under ? tools.top - words.bottom : words.top - tools.bottom);
    })
    .toBe(8);
  const { bar: tools, room } = await measure(page);
  expect(tools!.top).toBeGreaterThanOrEqual(room.top - 0.5);
  expect(tools!.bottom).toBeLessThanOrEqual(room.bottom + 0.5);
  expect(tools!.left).toBeGreaterThanOrEqual(room.left);
  expect(tools!.right).toBeLessThanOrEqual(room.right);
  expect([Math.round(tools!.width), Math.round(tools!.height)]).toEqual([219, 42]);
}

/** Scrolls the table so that the selected words stand `below` px under the headings, once those have stuck. */
async function scrollWordsTo(page: Page, below: number) {
  // Until the headings stick they move with the words, so the first scroll can fall short.
  for (let i = 0; i < 8; i += 1) {
    const { words, room } = await measure(page);
    const by = Math.round(words!.top - room.top - below);
    if (!by) return;
    await page.locator('.v3-bk-wrap').evaluate((el, delta) => void (el.scrollTop += delta), by);
  }
}

async function zoomTo(page: Page, scale: number) {
  await page.locator('.v3-bk-wrap').evaluate(
    (wrap, { scale, cap, rate }) => {
      const at = wrap.getBoundingClientRect();
      const now = Number((wrap.querySelector('.v3-bk-grid') as HTMLElement).style.zoom || 1);
      // Ctrl+scroll steps multiply the scale the table has.
      for (let left = -Math.log(scale / now) / rate; Math.abs(left) > 1e-6; ) {
        const deltaY = Math.max(-cap, Math.min(cap, left));
        wrap.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY, clientX: at.left, clientY: at.top }));
        left -= deltaY;
      }
    },
    { scale, cap: WHEEL_CAP, rate: WHEEL_RATE },
  );
  await expect.poll(() => page.locator('.v3-bk-grid').evaluate((el) => Number((el as HTMLElement).style.zoom || 1))).toBeCloseTo(scale, 2);
}

/** Scrolls to the end of the table, where the last row is, and makes sure its selected words are in the room. */
async function wordsInTheRoom(page: Page) {
  await page.locator('.v3-bk-wrap').evaluate((el) => {
    el.scrollLeft = 0;
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(async () => {
      const { words, room } = await measure(page);
      return Boolean(words && words.top > room.top && words.bottom < room.bottom);
    })
    .toBe(true);
}

/** The bar is centred on the words, where the room has space for that. */
async function expectCentred(page: Page) {
  await expect
    .poll(async () => {
      const { words, bar: tools } = await measure(page);
      return words && tools ? Math.abs((words.left + words.right - tools.left - tools.right) / 2) : null;
    })
    .toBeLessThanOrEqual(1.5);
}

async function picture(page: Page, name: string) {
  const folder = process.env.WORDS_SHOTS;
  if (folder) await page.screenshot({ path: path.join(folder, `${test.info().project.name}-${name}.png`) });
}

test.describe('the scenes open in the state of their pictures', () => {
  test('words: the bar above two selected words in the last row', async ({ page }) => {
    await openTable(page, '/dev/v3/S671-words');
    await expectBeside(page);
    expect(await selectedText(page)).toBe('Christmas Eve');
    await expect(bar(page).getByRole('button')).toHaveCount(6);
    await picture(page, 'S671-words');
  });

  test('words-more: the second row', async ({ page }) => {
    await openTable(page, '/dev/v3/S671-words-more');
    await expect(tool(page, 'Clear formatting')).toBeVisible();
    await expect(tool(page, 'Fewer tools')).toHaveAttribute('aria-expanded', 'true');
    await picture(page, 'S671-words-more');
  });

  test('words-colour: the swatches, above the bar and clear of the words', async ({ page }) => {
    await openTable(page, '/dev/v3/S671-words-colour');
    const swatches = page.getByRole('dialog', { name: 'Text colour' });
    await expect(swatches).toBeVisible();
    const pop = (await swatches.boundingBox())!;
    const tools = (await bar(page).boundingBox())!;
    expect(pop.y + pop.height).toBeLessThanOrEqual(tools.y + 2);
    await picture(page, 'S671-words-colour');
  });

  test('words-link: the cell link field, its button pressed', async ({ page }) => {
    await openTable(page, '/dev/v3/S671-words-link');
    await expect(page.getByPlaceholder('Paste a link, then Enter')).toBeVisible();
    await expect(tool(page, 'Attach link')).toHaveAttribute('aria-pressed', 'true');
    await expect(bar(page)).toBeVisible();
    await picture(page, 'S671-words-link');
  });

  test('words-top: the words have left the room, so no bar', async ({ page }) => {
    await openTable(page, '/dev/v3/S671-words-top');
    await expect.poll(() => selectedText(page)).toBe('Service Producer');
    await expect.poll(() => page.locator('.v3-bk-wrap').evaluate((el) => el.scrollTop)).toBe(235);
    // There, and hidden: not merely absent.
    await expect(page.locator('.v3-wb')).toHaveCSS('visibility', 'hidden');
    await picture(page, 'S671-words-top');
  });

  test('words-first: below the words in the first row, the table not scrolled', async ({ page }) => {
    await openTable(page, '/dev/v3/S671-words-first');
    await expectBeside(page, 'below');
    expect(await selectedText(page)).toBe('Service Producer');
    await expect.poll(() => page.locator('.v3-bk-wrap').evaluate((el) => [el.scrollTop, el.scrollLeft])).toEqual([0, 0]);
    await picture(page, 'S671-words-first');
  });

  test('words-lastcol: the last text column', async ({ page }) => {
    await openTable(page, '/dev/v3/S671-words-lastcol');
    await expectBeside(page);
    expect(await selectedText(page)).toBe('Handheld');
    const last = (await page.locator('.v3-bk-grid thead th').count()) - 1;
    await expect(cellAt(page, 1, last).locator('.ProseMirror')).toBeFocused();
    await picture(page, 'S671-words-lastcol');
  });

  for (const [name, scale, width] of [
    ['S671-words-zoom60', 0.6, 1200],
    ['S671-words-zoom200', 2, 1440],
  ] as const) {
    test(`${name}: zoom ${scale * 100}%`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openTable(page, '/dev/v3/' + name);
      await expectBeside(page);
      expect(await selectedText(page)).toBe('Christmas');
      expect(await page.locator('.v3-bk-grid').evaluate((el) => Number((el as HTMLElement).style.zoom))).toBeCloseTo(scale, 2);
      await picture(page, name);
    });
  }

  for (const [name, size] of [
    ['S671-words-small', -3],
    ['S671-words-large', 3],
  ] as const) {
    test(`${name}: text size ${size}`, async ({ page }) => {
      await openTable(page, '/dev/v3/' + name);
      await expect(page.locator('html')).toHaveAttribute('data-tc-size', String(size));
      await expectBeside(page);
      expect(await selectedText(page)).toBe('Christmas Eve');
      await picture(page, name);
    });
  }

  test('words-none: a cell open with nothing selected, and no bar', async ({ page }) => {
    await openTable(page, '/dev/v3/S671-words-none');
    await expect(editorBox(page)).toBeFocused();
    // Past the steps of the other scenes, which select 200ms after the focus.
    await page.waitForTimeout(600);
    expect(await selectedText(page)).toBe('');
    await expect(bar(page)).toHaveCount(0);
    await picture(page, 'S671-words-none');
  });
});

test('the table keeps its room: 779px and 10 activities with a cell open in the last row, and the same with words selected', async ({ page }) => {
  await openTable(page, '/dev/v3/S671-words');
  await expectBeside(page);
  const chosen = await measure(page);
  expect([chosen.height, chosen.whole]).toEqual([779, 10]);
  await page.keyboard.press('ArrowRight');
  await expect(bar(page)).toBeHidden();
  const open = await measure(page);
  expect([open.height, open.whole]).toEqual([779, 10]);
});

for (const size of [-3, 3]) {
  test(`text size ${size}: beside the words, at the same size`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('runsheet.typeControls.v1', JSON.stringify({ size: value, v: 2 })), size);
    await openTable(page);
    await expect(page.locator('html')).toHaveAttribute('data-tc-size', String(size));
    await openCell(page, LAST_ROW, DETAIL);
    await drag(page, 13);
    await expectBeside(page);
  });
}

for (const scale of [0.6, 2]) {
  test(`zoom ${scale * 100}%: beside the words, at the same size`, async ({ page }) => {
    // A table zooms out no further than fits it whole: at 1440 that is 71%.
    if (scale < 1) await page.setViewportSize({ width: 1200, height: 900 });
    await openTable(page);
    await zoomTo(page, scale);
    await openCell(page, LAST_ROW, DETAIL);
    await drag(page, 9);
    await expectBeside(page);
    // The zoom changed under the bar: it follows the words.
    await zoomTo(page, 1);
    await wordsInTheRoom(page);
    await expectBeside(page);
    await expectCentred(page);
  });
}

test('the first and the last row, the first and the last text column', async ({ page }) => {
  await openTable(page);
  const last = (await page.locator('.v3-bk-grid thead th').count()) - 1;
  for (const [row, col] of [
    [0, DETAIL],
    [LAST_ROW, DETAIL],
    [0, last],
    [LAST_ROW, last],
  ]) {
    await openCell(page, row, col);
    await page.keyboard.type(' Check');
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => selectedText(page)).toBe('Check');
    await expectBeside(page);
    await page.keyboard.press('Escape');
    await expect(editorBox(page)).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
  }
});

test('below the words when the headings are in the way, gone when the words leave the room, back with them', async ({ page }) => {
  await openTable(page);
  // A row the table can bring right under its headings: the last rows stop at the end of the scroll.
  await openCell(page, 2, DETAIL);
  await drag(page, 5);
  await expect(bar(page)).toBeVisible();
  await scrollWordsTo(page, 20);
  await expectBeside(page, 'below');
  // Its swatches open away from the words, and the link field it opens is not under it.
  await tool(page, 'Text colour').click();
  const under = (await bar(page).boundingBox())!;
  expect((await page.getByRole('dialog', { name: 'Text colour' }).boundingBox())!.y).toBeGreaterThanOrEqual(under.y + under.height - 2);
  await tool(page, 'Text colour').click();
  await tool(page, 'Attach link').click();
  await expect
    .poll(async () => (await bar(page).boundingBox())!.y - (await page.locator('.v3-bk-link').boundingBox().then((b) => b!.y + b!.height)))
    .toBeGreaterThanOrEqual(7.5);
  await tool(page, 'Attach link').click();
  // The editor takes the focus back a frame later, and the words are selected again only then.
  await expect(editorBox(page)).toBeFocused();
  await expect.poll(() => selectedText(page)).toBe('Final');
  await scrollWordsTo(page, -80);
  await expect(bar(page)).toBeHidden();
  await scrollWordsTo(page, 200);
  await expectBeside(page);
  // Sideways, under the pinned Activity column.
  await page.locator('.v3-bk-wrap').evaluate((el) => void (el.scrollLeft = 700));
  await expect(bar(page)).toBeHidden();
  await page.locator('.v3-bk-wrap').evaluate((el) => void (el.scrollLeft = 0));
  await expect(bar(page)).toBeVisible();
});

test('follows the words when the Activity column is unpinned, and pinned again', async ({ page }) => {
  await openTable(page);
  await openCell(page, 2, DETAIL);
  await drag(page, 5);
  await expectBeside(page);
  // Sideways until the words lie under the pinned column.
  const { words } = await measure(page);
  await page.locator('.v3-bk-wrap').evaluate((el, by) => void (el.scrollLeft += by), words!.left - 360);
  await expect(bar(page)).toBeHidden();
  const pin = page.locator('.v3-bk-pin');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await expectBeside(page);
  await expectCentred(page);
  // The unpinned column has scrolled away: press its pin without scrolling back to it.
  await pin.dispatchEvent('click');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(bar(page)).toBeHidden();
});

test('follows the words after the window is resized', async ({ page }) => {
  await openTable(page);
  await openCell(page, LAST_ROW, DETAIL);
  await drag(page, 13);
  await expectBeside(page);
  await page.setViewportSize({ width: 1200, height: 760 });
  await wordsInTheRoom(page);
  await expectBeside(page);
  await expectCentred(page);
});

test('hidden while the mouse is still dragging', async ({ page }) => {
  await openTable(page);
  await openCell(page, LAST_ROW, DETAIL);
  await drag(page, 13, false);
  await expect.poll(() => selectedText(page)).toBe('Christmas Eve');
  await expect(bar(page)).toHaveCount(0);
  await page.mouse.up();
  await expectBeside(page);
});

test('a press keeps the cell open and the words selected, and the cell undoes it', async ({ page }) => {
  await openTable(page);
  await openCell(page, LAST_ROW, DETAIL);
  await drag(page, 13);
  await tool(page, 'Bold').click();
  await expect(editorBox(page).locator('strong')).toHaveText('Christmas Eve');
  await expect(editorBox(page)).toBeFocused();
  expect(await selectedText(page)).toBe('Christmas Eve');
  await expect(tool(page, 'Bold')).toHaveAttribute('aria-pressed', 'true');
  await expectBeside(page);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editorBox(page).locator('strong')).toHaveCount(0);
});

test('Alt+F10 goes into the bar, the keys move along it, Escape returns to the words, a second Escape closes the cell', async ({ page }) => {
  await openTable(page);
  await openCell(page, LAST_ROW, DETAIL);
  await drag(page, 13);
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press('Alt+F10');
  await expect(tool(page, 'Bold')).toBeFocused();
  await page.keyboard.press('End');
  await expect(tool(page, 'More tools')).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await expect(tool(page, 'Text colour')).toBeFocused();
  await page.keyboard.press('Enter');
  const swatches = page.getByRole('dialog', { name: 'Text colour' });
  await expect(swatches.getByRole('radio', { name: 'Default colour' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(swatches).toHaveCount(0);
  await expect(editorBox(page).locator('span[style*="color"]')).toHaveText('Christmas Eve');
  await expect(editorBox(page)).toBeFocused();
  await page.keyboard.press('Alt+F10');
  await expect(tool(page, 'Bold')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editorBox(page)).toBeFocused();
  expect(await selectedText(page)).toBe('Christmas Eve');
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editorBox(page)).toHaveCount(0);
});

test('Escape shuts swatches the mouse opened, and the cell keeps what was typed', async ({ page }) => {
  await openTable(page);
  await openCell(page, LAST_ROW, DETAIL);
  await page.keyboard.type(' Check');
  await drag(page, 13);
  await tool(page, 'Text colour').click();
  const swatches = page.getByRole('dialog', { name: 'Text colour' });
  await expect(swatches).toBeVisible();
  await expect(editorBox(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(swatches).toHaveCount(0);
  await expect(editorBox(page)).toContainText('Check');
  await expect(editorBox(page)).toBeFocused();
  expect(await selectedText(page)).toBe('Christmas Eve');
});

test('a swatch chosen with the keys, and the link field shut again, leave the second row open', async ({ page }) => {
  await openTable(page);
  await openCell(page, LAST_ROW, DETAIL);
  await drag(page, 13);
  await tool(page, 'More tools').click();
  await tool(page, 'Highlight').focus();
  await page.keyboard.press('Enter');
  const swatches = page.getByRole('dialog', { name: 'Highlight' });
  await expect(swatches.getByRole('radio').first()).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(swatches).toHaveCount(0);
  await expect(editorBox(page)).toBeFocused();
  await expect(tool(page, 'Fewer tools')).toHaveAttribute('aria-expanded', 'true');
  await tool(page, 'Attach link').click();
  await expect(page.getByPlaceholder('Paste a link, then Enter')).toBeFocused();
  await tool(page, 'Attach link').click();
  await expect(editorBox(page)).toBeFocused();
  await expect(tool(page, 'Fewer tools')).toHaveAttribute('aria-expanded', 'true');
  expect(await selectedText(page)).toBe('Christmas Eve');
});

test('Attach link gives the link to the cell', async ({ page }) => {
  await openTable(page);
  await openCell(page, LAST_ROW, DETAIL);
  await drag(page, 13);
  await tool(page, 'Attach link').click();
  const field = page.getByPlaceholder('Paste a link, then Enter');
  await expect(field).toBeFocused();
  await field.fill('https://example.org/eve');
  await field.press('Enter');
  await expect(cellAt(page, LAST_ROW, DETAIL).getByRole('link', { name: 'Open example.org' })).toBeVisible();
});

test('no bar for a selection in the title, in Duration or in the link field', async ({ page }) => {
  await openTable(page);
  for (const [col, field] of [
    [0, page.getByRole('textbox', { name: `Activity title, row ${LAST_ROW + 1}` })],
    [1, page.getByRole('textbox', { name: 'Duration, Wrap-up and Announcements' })],
  ] as const) {
    await cellAt(page, LAST_ROW, col).dblclick();
    await field.selectText();
    await expect.poll(() => field.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBeGreaterThan(0);
    await expect(bar(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
  }
  await openCell(page, LAST_ROW, DETAIL);
  await page.getByRole('button', { name: 'Attach link', exact: true }).click();
  const link = page.getByPlaceholder('Paste a link, then Enter');
  await link.fill('https://example.org');
  await link.selectText();
  await expect(bar(page)).toHaveCount(0);
});

test('no bar for someone who may only read', async ({ page }) => {
  await openTable(page, '/dev/v3/S670-viewer?view=bulk');
  const words = page.getByText('Christmas Eve service times. Dismiss.');
  await words.dblclick();
  await words.evaluate((el) => window.getSelection()!.selectAllChildren(el));
  expect(await selectedText(page)).toContain('Christmas Eve');
  await expect(editorBox(page)).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
});

test.describe('on a touch keyboard', () => {
  test.use({ hasTouch: true });

  test('no bar beside the words', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await openTable(page);
    await cellAt(page, LAST_ROW, DETAIL).tap();
    await cellAt(page, LAST_ROW, DETAIL).tap();
    await expect(editorBox(page)).toBeFocused();
    await afterFocusCheck(page);
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => selectedText(page)).not.toBe('');
    // The small bar stays away; on a touch keyboard its tools are the cell bar's (issue 671 G).
    await expect(page.locator('.v3-wb')).toHaveCount(0);
    await expect(page.locator('.v3-cb').getByRole('toolbar', { name: 'Format the selected words' })).toHaveCount(1);
  });
});
