import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 671, A10: the letters and icons of the phone tools keep their size at every Runsheet text size, as in the stamped
 * cover/390-words-large. Words are selected on a phone with the keyboard up, as phone.pw.ts does, and the computed sizes
 * are read at text size -3, 0 and +3 in Chromium and WebKit. Scrolling the row to its end and S671-phone-large are not
 * here: they belong to the repair branch X1.
 *
 *   WORDS_PORT=33671 pnpm exec playwright test -c tests/table-words-671/playwright.config.ts toolsize
 */

const PHONE = { width: 390, height: 844 };
/** The on-screen keyboard of the phone pictures, in px: the cell bar sits on top of it. */
const KEYBOARD = 291;
const TABLE = '/dev/v3/S670-tabs?view=bulk';
const DETAIL = 3;
const LAST_ROW = 12;
const TYPE_PREFS_KEY = 'runsheet.typeControls.v1';
/** --tc-l, the Default step of the large size: the letters keep it at every text size. */
const LETTER_PX = '18px';
/** The icons' fixed size. */
const ICON_PX = '20px';

test.use({ hasTouch: true, viewport: PHONE });

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The keyboard is up: the visual viewport is shorter than the layout viewport by its height, from the first script on.
  await page.addInitScript((keyboard: number) => {
    const view = {
      offsetTop: 0,
      offsetLeft: 0,
      scale: 1,
      get height() {
        return window.innerHeight - keyboard;
      },
      get width() {
        return window.innerWidth;
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => view });
  }, KEYBOARD);
});
test.afterEach(() => expect(errors).toEqual([]));

const cellAt = (page: Page, row: number, col: number) => page.locator(`.v3-bk-grid [data-cell="${row}:${col}"]`);
const editor = (page: Page) => page.locator('.v3-bk-grid .ProseMirror');
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Format the selected words' });

/** As in phone.pw.ts: returns once ProseMirror's look at the selection, 20ms after the editor's focus, has happened. */
const afterFocusCheck = (page: Page) => page.evaluate(() => new Promise<void>((done) => void setTimeout(done, 20)));

/** Opens the Detail cell of the last row: a tap selects it, a second tap opens it. */
async function openLastDetail(page: Page) {
  await page.goto(TABLE);
  await expect(page.locator('.v3-bk-grid tbody tr[data-row]')).toHaveCount(13);
  await cellAt(page, LAST_ROW, DETAIL).tap();
  await cellAt(page, LAST_ROW, DETAIL).tap();
  await expect(editor(page)).toBeFocused();
  await afterFocusCheck(page);
}

/** Selects the first `count` words of the open cell, and answers with their text. */
async function selectWords(page: Page, count: number): Promise<string> {
  return editor(page).evaluate((el, words) => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode() as Text;
    const end = [...(text.textContent ?? '').matchAll(/\S+/g)][words - 1];
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, end.index! + end[0].length);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return range.toString();
  }, count);
}

/** Every button of the phone tool row, the ones off its right edge too: its label, the glyphs it draws with their computed font size, and its icon. */
const readRow = (page: Page) =>
  page.locator('.v3-cb-scroll > button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const ownText = (el: Element) =>
        Array.from(el.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '');
      const glyphs = [button, ...Array.from(button.querySelectorAll('*'))]
        .filter(ownText)
        .map((el) => ({ text: (el.textContent ?? '').trim(), font: getComputedStyle(el).fontSize }));
      const svg = button.querySelector('svg');
      const icon = svg ? { width: getComputedStyle(svg).width, height: getComputedStyle(svg).height } : null;
      return { label: button.getAttribute('aria-label') ?? '', glyphs, icon };
    }),
  );

for (const size of [-3, 0, 3]) {
  test(`the phone tools keep their letters and icons at text size ${size}`, async ({ page }) => {
    // The init script runs in the page: the storage key goes in as an argument, not as a module constant.
    await page.addInitScript(
      ({ key, value }: { key: string; value: number }) => localStorage.setItem(key, JSON.stringify({ size: value, v: 2 })),
      { key: TYPE_PREFS_KEY, value: size },
    );
    await openLastDetail(page);
    await selectWords(page, 2);
    await expect(tools(page)).toBeVisible();
    if (size === 0) await expect(page.locator('html')).not.toHaveAttribute('data-tc-size');
    else await expect(page.locator('html')).toHaveAttribute('data-tc-size', String(size));

    const row = await readRow(page);
    const glyphs = row.flatMap((button) => button.glyphs);
    const icons = row.flatMap((button) => (button.icon ? [button.icon] : []));
    expect(row.map((button) => button.label)).toEqual(
      expect.arrayContaining(['Bold', 'Italic', 'Underline', 'Strikethrough', 'Text colour']),
    );
    expect(glyphs.map((glyph) => glyph.text)).toEqual(expect.arrayContaining(['B', 'A', 'I', 'U', 'S']));
    // Printed as "text font" for each glyph that is not the Default size, so a failure names the letter and its size.
    expect(glyphs.filter((glyph) => glyph.font !== LETTER_PX).map((glyph) => `${glyph.text} ${glyph.font}`)).toEqual([]);
    expect(icons.length).toBeGreaterThan(0);
    expect(icons.filter((icon) => icon.width !== ICON_PX || icon.height !== ICON_PX)).toEqual([]);

    const folder = process.env.WORDS_SHOTS;
    if (folder) await page.screenshot({ path: path.join(folder, `${test.info().project.name}-toolsize-${size}.png`) });
  });
}
