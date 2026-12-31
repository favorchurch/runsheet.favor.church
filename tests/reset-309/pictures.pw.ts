import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { dialog, line, menu, open, openSheet, press, toast } from './support';

/** Every state of the stamped design at 390 and 1440, from Chromium: RESET_SHOTS says where they go. */
const SHOTS = process.env.RESET_SHOTS ?? path.resolve(__dirname, '../../.scratch/reset-309/shots');
const ASK = 'Reset to template?';

test.skip(({ browserName }) => browserName !== 'chromium');

for (const width of [390, 1440]) {
  const shot = async (page: Page, name: string) => {
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, `${width}-${name}.png`) });
  };
  test(`pictures at ${width}`, async ({ page }) => {
    await open(page, 'R309-reset-play', width);
    await menu(page);
    await expect(line(page)).toBeVisible();
    await shot(page, '01-menu');
    await line(page).click();
    await expect(dialog(page, ASK).getByText('Replaced')).toBeVisible();
    await shot(page, '02-confirm');
    // Slowed down to catch it at work.
    await page.evaluate(() => (window as unknown as { resetServer: { slow(ms: number): void } }).resetServer.slow(1500));
    await press(page, ASK, 'Reset to template');
    await shot(page, '05-resetting');
    await page.evaluate(() => (window as unknown as { resetServer: { slow(ms: number): void } }).resetServer.slow(300));
    await expect(toast(page)).toContainText('Reset to Sunday Service.');
    await shot(page, '06-done-with-undo');
    await page.evaluate(() => {
      const server = (window as unknown as { resetServer: { rows(): Array<{ id: number }>; rename(id: number, title: string): void } }).resetServer;
      server.rename(server.rows()[0].id, 'Runsheet Huddle and prayer');
    });
    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect(dialog(page, 'Put the runsheet back?').getByRole('list')).toBeVisible();
    await shot(page, '07-undo-after-a-change');

    await open(page, 'R309-reset-live', width);
    await openSheet(page);
    await shot(page, '03-live');
    await open(page, 'R309-reset-editing', width);
    await openSheet(page);
    await shot(page, '04-someone-is-editing');
    await open(page, 'R309-reset-none', width);
    await openSheet(page);
    await press(page, ASK, 'Reset to template');
    await expect(dialog(page, ASK)).toContainText('Could not reset.');
    await shot(page, '08-failed-nothing-changed');
    await open(page, 'R309-reset-stop', width);
    await openSheet(page);
    await press(page, ASK, 'Reset to template');
    await expect(dialog(page, 'Reset stopped part way')).toBeVisible();
    await shot(page, '09-stopped-part-way');

    await open(page, 'R309-reset', width);
    await press(page, ASK, 'Reset to template');
    await expect(toast(page)).toContainText('Reset to Sunday Service.');
    await expect(toast(page)).toHaveCount(0);
    await menu(page);
    await page.getByRole('menuitem', { name: 'Version history' }).click();
    await expect(dialog(page, 'Version history').getByRole('listitem').first()).toContainText('Reset to template');
    await shot(page, '10-history-after-a-reset');
    await dialog(page, 'Version history').getByRole('button', { name: /^Restore/ }).first().click();
    await expect(dialog(page, 'Restore this version?')).toContainText('come back as they were');
    await shot(page, '11-restore-the-version-before');
    await open(page, 'R309-reset-offline', width);
    await menu(page);
    await shot(page, '12-menu-offline');
  });
}
