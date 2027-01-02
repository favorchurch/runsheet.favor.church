import { expect, test } from 'playwright/test';
import { SIZES, done, keyboardDown, keyboardUp, openCell, openScene, save, sent } from './helpers';

/**
 * Runsheet 757, the missed tap, by a real touch. The keyboard is emulated by shrinking the visual viewport (see
 * helpers.ts): no real phone keyboard was tried.
 *
 * Before the fix the Save bar was shown above the keyboard. A finger on Save took the focus from the cell, the cell
 * bar went, the table's frame grew and the Save bar moved from under the finger before its release: nothing was saved.
 */
for (const width of [390, 820] as const) {
  test.describe('at ' + width, () => {
    test.use({ viewport: SIZES[width], hasTouch: true, isMobile: true });

    test('the first tap on Save saves, wherever Save is offered', async ({ page }) => {
      await openScene(page, 'table');
      await openCell(page, 8, 0);
      await page.keyboard.type(' again');
      await keyboardUp(page);
      // Save offered above the keyboard is pressed there. If it is not offered, Done is pressed first.
      if (!(await save(page).isVisible())) {
        await done(page).tap();
        await keyboardDown(page);
      }
      await save(page).tap();
      await expect.poll(() => sent(page), { timeout: 5_000 }).toContain('again');
    });
  });
}
