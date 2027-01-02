import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { KEYBOARD_PX, SIZES, keyboardDown, keyboardUp, openCell, openScene, save } from './helpers';

/**
 * The pictures of runsheet 757, in .scratch/757/pictures. No real phone keyboard was tried: the grey block marked
 * "Emulated keyboard" is drawn into the page for the picture, where the shrunk visual viewport ends.
 */
const OUT = path.resolve(__dirname, '../../.scratch/757/pictures');

async function picture(page: Page, name: string, keyboard: boolean) {
  await page.evaluate(
    ([height]) => {
      const block = document.createElement('div');
      block.id = 'emulated-keyboard';
      block.textContent = 'Emulated keyboard';
      block.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${height}px;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:#c9ccd3;color:#333;font:600 16px sans-serif`;
      if (height) document.body.append(block);
      return Promise.all(document.getAnimations().filter((one) => one.effect?.getTiming().iterations !== Infinity).map((one) => one.finished.catch(() => undefined)));
    },
    [keyboard ? KEYBOARD_PX : 0] as const,
  );
  await page.screenshot({ path: path.join(OUT, name + '.png') });
  await page.evaluate(() => document.getElementById('emulated-keyboard')?.remove());
}

test.skip(({ browserName }) => browserName !== 'chromium', 'one set of pictures');

for (const width of [390, 820] as const) {
  test.describe('at ' + width, () => {
    test.use({ viewport: SIZES[width], hasTouch: true, isMobile: true });

    test('the Table with the keyboard open and closed', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await page.keyboard.type(' again');
      await keyboardUp(page);
      await picture(page, `table-${width}-keyboard-open`, true);
      await keyboardDown(page);
      await expect(save(page)).toBeVisible();
      await picture(page, `table-${width}-keyboard-closed`, false);
    });
  });
}

test.describe('at 390, Cards', () => {
  test.use({ viewport: SIZES[390], hasTouch: true, isMobile: true });

  test('Cards with the keyboard open and closed', async ({ page }) => {
    await openScene(page, 'cards');
    await page.getByRole('button', { name: /^Key roles/ }).tap();
    await page.getByRole('button', { name: 'Service Director: Paolo Reyes. Change' }).tap();
    await page.locator('input.v3-rp-inp').focus();
    await keyboardUp(page);
    await picture(page, 'cards-390-keyboard-open', true);
    await keyboardDown(page);
    await page.keyboard.press('Escape');
    await expect(save(page)).toBeVisible();
    await save(page).scrollIntoViewIfNeeded();
    await picture(page, 'cards-390-keyboard-closed', false);
  });
});
