import { expect, test, type Locator, type Page } from 'playwright/test';
import { SIZES, cancel, cell, done, keyboardDown, keyboardUp, openCell, openScene, save, saveBar, sent, viewport } from './helpers';

/**
 * Runsheet 757: while a phone's keyboard is open, only the cell bar shows. By real touch, in Chromium and WebKit.
 *
 * NO REAL PHONE KEYBOARD WAS TRIED. These browsers open none: the keyboard is emulated by shrinking the visual
 * viewport and sending its resize event (helpers.ts). What a phone itself does on its hide key (which of them keep
 * the focus, what an input method commits) is not shown here.
 */
const buttons = (page: Page) => saveBar(page).getByRole('button');
const liveRegion = (page: Page) => page.locator('.v3-dbar-msg');
const drawnHeight = async (locator: Locator) => (await locator.boundingBox())?.height ?? 0;

/** The Save bar is there, unseen: no buttons, no height beyond its unseen live region's pixel, and no room kept. */
async function expectAway(page: Page) {
  await expect(saveBar(page)).toHaveAttribute('data-keyboard', 'true');
  await expect(buttons(page)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0);
  expect(await drawnHeight(saveBar(page))).toBeLessThanOrEqual(1);
  const margins = await page.locator('.v3-ws-fab, .tc-float, .v3-toast').evaluateAll((els) => els.map((el) => getComputedStyle(el).marginBottom));
  expect(margins.filter((margin) => margin !== '0px')).toEqual([]);
}

async function expectShown(page: Page) {
  await expect(save(page)).toBeVisible();
  await expect(cancel(page)).toBeVisible();
  expect(await drawnHeight(saveBar(page))).toBeGreaterThan(40);
}

/** Taps once, and holds that the bar was where it was pressed when the click reached it: a button itself sinks a pixel. */
async function tapStill(button: Locator) {
  await button.evaluate((el) => {
    const page = window as unknown as { __press?: number[] };
    page.__press = [];
    const top = () => page.__press!.push(Math.round(el.closest('.v3-dbar')!.getBoundingClientRect().top));
    el.addEventListener('pointerdown', top, { once: true });
    el.addEventListener('click', top, { once: true, capture: true });
  });
  await button.tap();
  const tops = await button.page().evaluate(() => (window as unknown as { __press: number[] }).__press);
  expect(tops).toHaveLength(2);
  expect(tops[1]).toBe(tops[0]);
}

for (const width of [390, 820] as const) {
  test.describe('at ' + width, () => {
    test.use({ viewport: SIZES[width], hasTouch: true, isMobile: true });

    test('the keyboard leaves only the cell bar, and the message is neither remounted nor said again', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await page.keyboard.type(' again');
      // The focus alone is no keyboard: a tablet with a real one keeps both bars.
      await expectShown(page);
      await liveRegion(page).evaluate((el) => {
        const page = window as unknown as { __region: Element; __said: number };
        page.__region = el;
        page.__said = 0;
        new MutationObserver((changes) => (page.__said += changes.length)).observe(el, { childList: true, characterData: true, subtree: true });
      });

      await keyboardUp(page);
      await expectAway(page);
      await expect(page.locator('.v3-cb')).toBeVisible();
      await expect(done(page)).toBeVisible();
      await expect(liveRegion(page)).toHaveText('1 change not saved');
      await page.keyboard.type(' and more');

      await keyboardDown(page);
      await expectShown(page);
      expect(await page.evaluate(() => (window as unknown as { __region: Element }).__region === document.querySelector('.v3-dbar-msg'))).toBe(true);
      expect(await page.evaluate(() => (window as unknown as { __said: number }).__said)).toBe(0);
    });

    test('Done, then Save with one tap', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await keyboardUp(page);
      await page.keyboard.type(' again');
      await done(page).tap();
      await keyboardDown(page);
      await tapStill(save(page));
      await expect.poll(() => sent(page)).toBe('MC2 again');
    });

    test('the keyboard is hidden with the focus kept, then Cancel with one tap', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await keyboardUp(page);
      await page.keyboard.type(' again');
      await keyboardDown(page);
      await expect(page.locator(cell(8, 0) + ' textarea')).toBeFocused();
      await expectShown(page);
      await tapStill(cancel(page));
      await expect(page.locator(cell(8, 0) + ' textarea')).toHaveValue('MC2');
      await expect(page.locator('.v3-cb')).toHaveCount(0);
      await expect(buttons(page)).toHaveCount(0);
      expect(await sent(page)).toBe('');
    });

    test('the keyboard is hidden with the focus kept, then Save with one tap', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await keyboardUp(page);
      await page.keyboard.type(' again');
      await keyboardDown(page);
      await tapStill(save(page));
      await expect.poll(() => sent(page)).toBe('MC2 again');
      await expect(page.locator('.v3-cb')).toHaveCount(0);
    });

    test('a tap elsewhere closes the cell, then Save with one tap', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await keyboardUp(page);
      await page.keyboard.type(' again');
      await page.locator('.v3-bk-lead h1').tap();
      await expect(page.locator('.v3-cb')).toHaveCount(0);
      await keyboardDown(page);
      await tapStill(save(page));
      await expect.poll(() => sent(page)).toBe('MC2 again');
    });

    test('the people search and the song search take the Save bar away too', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await page.keyboard.type(' again');
      await done(page).tap();
      // A People cell opens at its second tap; a song's name opens its picker at once.
      for (const [opener, taps, search] of [
        [page.locator(cell(8, 2)), 2, page.getByRole('searchbox', { name: 'Search people in Rock' })],
        [page.locator(cell(5, 0) + ' .v3-bk-song'), 1, page.locator('.v3-search input[type="search"]')],
      ] as const) {
        for (let tap = 0; tap < taps; tap += 1) await opener.tap();
        await search.focus();
        await keyboardUp(page);
        await expectAway(page);
        await keyboardDown(page);
        await expect(saveBar(page)).not.toHaveAttribute('data-keyboard', 'true');
        await expect(buttons(page)).toHaveCount(2);
        await page.keyboard.press('Escape');
        await expect(search).toHaveCount(0);
      }
    });

    test('a browser bar and a pinch zoom are not taken for a keyboard', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await page.keyboard.type(' again');
      // An address bar and a toolbar, or the strip a tablet shows for a real keyboard.
      await viewport(page, 100);
      await expectShown(page);
      // Zoomed in to twice the size, with no keyboard: half the height is on screen.
      await viewport(page, 0, 2);
      await expectShown(page);
      // Zoomed in, with the keyboard up.
      await viewport(page, 300, 2);
      await expectAway(page);
    });

    test('a Save that failed reads as not saved in the cell bar while typing', async ({ page }) => {
      await openScene(page, 'failed');
      await openCell(page, 8, 0);
      await page.keyboard.type(' again');
      await done(page).tap();
      await save(page).tap();
      await expect(liveRegion(page)).toContainText('Could not save');
      await openCell(page, 8, 0);
      await keyboardUp(page);
      await expectAway(page);
      await expect(page.locator('.v3-cb-s')).toHaveText(' · Not saved');
      await expect(page.locator('.v3-sync')).toHaveText('1 not saved');
    });

    test('offline, a change reads as not saved in the cell bar while typing', async ({ page }) => {
      await openScene(page, 'offline');
      await openCell(page, 8, 0);
      await keyboardUp(page);
      await page.keyboard.type(' again');
      await expectAway(page);
      await expect(page.locator('.v3-cb-s')).toHaveText(' · Not saved');
      await expect(page.locator('.v3-sync')).toContainText(/Offline|not saved/);
    });

    test('in Cards, a field with the keyboard takes the Save bar away, and one tap then saves', async ({ page }) => {
      await openScene(page, 'cards');
      await expectShown(page);
      await page.getByRole('button', { name: /^Key roles/ }).tap();
      await page.getByRole('button', { name: 'Service Director: Paolo Reyes. Change' }).tap();
      const field = page.locator('input.v3-rp-inp');
      await field.focus();
      await keyboardUp(page);
      await expectAway(page);
      await keyboardDown(page);
      await expect(field).toBeFocused();
      // Under 600 the picker is a sheet over the page: it is closed first.
      if (width < 600) await page.keyboard.press('Escape');
      await expectShown(page);
      await tapStill(save(page));
      await expect.poll(() => sent(page)).toBe('MC2 and offering');
    });
  });
}

test.describe('composing, at 390 (Chromium: the only one of the two that can hold a composition open)', () => {
  test.use({ viewport: SIZES[390], hasTouch: true, isMobile: true });
  test.skip(({ browserName }) => browserName !== 'chromium', 'no input method to drive');

  for (const [name, row, col] of [
    ['a title box', 8, 0],
    ['a text cell', 8, 3],
  ] as const) {
    for (const way of ['Done', 'the hide key'] as const) {
      test(`the letters still being composed in ${name} are saved after ${way}`, async ({ page }) => {
        await openScene(page, 'table');
        await openCell(page, row, col);
        await keyboardUp(page);
        await page.keyboard.type(' ok ');
        const input = await page.context().newCDPSession(page);
        await input.send('Input.imeSetComposition', { text: 'salamat', selectionStart: 7, selectionEnd: 7 });
        if (way === 'Done') await done(page).tap();
        await keyboardDown(page);
        await tapStill(save(page));
        await expect.poll(() => sent(page)).toContain('ok salamat');
      });

      test(`the letters still being composed in ${name} are dropped by Cancel after ${way}`, async ({ page }) => {
        await openScene(page, 'table');
        const words = page.locator(cell(row, col));
        const before = await words.innerText();
        await openCell(page, row, col);
        await keyboardUp(page);
        await page.keyboard.type(' ok ');
        const input = await page.context().newCDPSession(page);
        await input.send('Input.imeSetComposition', { text: 'salamat', selectionStart: 7, selectionEnd: 7 });
        if (way === 'Done') await done(page).tap();
        await keyboardDown(page);
        await tapStill(cancel(page));
        await expect(buttons(page)).toHaveCount(0);
        await expect(words).toHaveText(before, { useInnerText: true });
        await expect(words).not.toContainText('salamat');
        expect(await sent(page)).toBe('');
      });
    }
  }
});

test.describe('a desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('keeps its Save bar whatever the window does, and a click saves', async ({ page }) => {
    await openScene(page, 'table');
    await page.locator(cell(8, 0)).dblclick();
    await page.keyboard.type(' again');
    await keyboardUp(page);
    await expect(page.locator('.v3-cb')).toHaveCount(0);
    await expectShown(page);
    await save(page).click();
    await expect.poll(() => sent(page)).toBe('MC2 again');
  });
});
