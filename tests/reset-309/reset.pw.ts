import { expect, test } from 'playwright/test';
import { dialog, fits, line, menu, open, openSheet, press, settled, titles, toast } from './support';

const ASK = 'Reset to template?';
const STOPPED = 'Reset stopped part way';

for (const width of [360, 390, 820, 1440]) {
  test.describe(`at ${width}`, () => {
    test('the menu line resets, and Undo brings every activity back', async ({ page }) => {
      await open(page, 'R309-reset-play', width);
      const before = await titles(page);
      await menu(page);
      await expect(line(page)).toBeInViewport({ ratio: 1 });
      await fits(page);
      await line(page).click();
      await expect(dialog(page, ASK).getByText('18 activities · updated 2 Dec')).toBeVisible();
      await expect(dialog(page, ASK).getByRole('button', { name: 'Cancel' })).toBeFocused();
      await fits(page);
      await press(page, ASK, 'Reset to template');
      await expect(dialog(page, ASK).getByRole('button', { name: 'Resetting' })).toBeVisible();
      // Neither Escape nor Back closes it while it works.
      await page.keyboard.press('Escape');
      await page.goBack();
      await expect(dialog(page, ASK)).toBeVisible();
      await expect(toast(page)).toContainText('Reset to Sunday Service.');
      await expect(dialog(page, ASK)).toHaveCount(0);
      expect(await titles(page)).toHaveLength(18);
      await fits(page);
      await toast(page).getByRole('button', { name: 'Undo' }).click();
      await expect(toast(page)).toContainText('Your runsheet is back as it was.');
      expect(await titles(page)).toEqual(before);
    });

    test('Undo after another change lists it first', async ({ page }) => {
      await open(page, 'R309-reset-play', width);
      await openSheet(page);
      await press(page, ASK, 'Reset to template');
      await expect(toast(page)).toContainText('Reset to Sunday Service.');
      await page.evaluate(() => {
        const server = (window as unknown as { resetServer: { rows(): Array<{ id: number }>; rename(id: number, title: string): void } }).resetServer;
        server.rename(server.rows()[0].id, 'Runsheet Huddle and prayer for everyone who serves today');
      });
      await toast(page).getByRole('button', { name: 'Undo' }).click();
      const sheet = dialog(page, 'Put the runsheet back?');
      await expect(sheet.getByRole('list', { name: 'Changed since then' })).toContainText('Changed: Runsheet Huddle and prayer');
      await fits(page);
      expect(await titles(page)).toHaveLength(18);
      await sheet.getByRole('button', { name: 'Put it back' }).click();
      await expect(toast(page)).toContainText('Your runsheet is back as it was.');
      expect(await titles(page)).toHaveLength(13);
    });

    test('Restore on the version before the reset puts the runsheet back', async ({ page }) => {
      await open(page, 'R309-reset-play', width);
      const before = await titles(page);
      await openSheet(page);
      await press(page, ASK, 'Reset to template');
      await expect(toast(page)).toContainText('Reset to Sunday Service.');
      await menu(page);
      await page.getByRole('menuitem', { name: 'Version history' }).click();
      const versions = dialog(page, 'Version history');
      await expect(versions.getByRole('listitem').first()).toContainText('Reset to template "Sunday Service". 13 activities replaced by 18.');
      await versions.getByRole('button', { name: /^Restore/ }).first().click();
      const confirm = dialog(page, 'Restore this version?');
      await expect(confirm).toContainText('All 13 activities come back as they were, with their people, songs and notes. The 18 there now go.');
      await fits(page);
      await confirm.getByRole('button', { name: 'Restore version' }).click();
      await expect(versions).toContainText('It is saved as a new version on top.');
      await press(page, 'Version history', 'Close');
      await expect(versions).toHaveCount(0);
      expect(await titles(page)).toEqual(before);
    });

    test('stopped part way, it is there after a reload and can be put back', async ({ page }) => {
      await open(page, 'R309-reset-stop', width);
      const before = await titles(page);
      await openSheet(page);
      await press(page, ASK, 'Reset to template');
      await expect(dialog(page, STOPPED)).toContainText('Rock stopped answering. Some activities are from the template and some are yours.');
      await expect(dialog(page, STOPPED)).toContainText('Put it back returns your 13 activities. Try again finishes the reset.');
      await fits(page);
      await page.reload();
      await settled(page);
      await expect(dialog(page, STOPPED)).toContainText('returns your 13 activities');
      await fits(page);
      await press(page, STOPPED, 'Put it back');
      await expect(toast(page)).toContainText('Your runsheet is back as it was.');
      expect(await titles(page)).toEqual(before);
    });
  });
}

test('stopped part way, Try again finishes the reset', async ({ page }) => {
  await open(page, 'R309-reset-stop', 390);
  await openSheet(page);
  await press(page, ASK, 'Reset to template');
  await press(page, STOPPED, 'Try again');
  await expect(toast(page)).toContainText('Reset to Sunday Service.');
  expect(await titles(page)).toHaveLength(18);
});

test('failed with nothing changed says so, and works the next time', async ({ page }) => {
  await open(page, 'R309-reset-none', 390);
  await openSheet(page);
  await press(page, ASK, 'Reset to template');
  await expect(dialog(page, ASK)).toContainText('Could not reset. Nothing was changed. Try again.');
  expect(await titles(page)).toHaveLength(13);
  await press(page, ASK, 'Reset to template');
  await expect(toast(page)).toContainText('Reset to Sunday Service.');
});

test('someone who is editing holds it, until they are done', async ({ page }) => {
  await open(page, 'R309-reset-editing', 390);
  await openSheet(page);
  await expect(dialog(page, ASK)).toContainText('Paolo Reyes is editing Sermon. Reset when they are done.');
  const button = dialog(page, ASK).getByRole('button', { name: 'Reset to template' });
  await expect(button).toBeDisabled();
  await page.evaluate(() => (window as unknown as { resetServer: { setEditing(now: null): void } }).resetServer.setEditing(null));
  await expect(button).toBeEnabled();
});

test('a template with sections: their ends and the start time read as the template gives them', async ({ page }) => {
  await open(page, 'R309-reset-sections', 1440);
  await openSheet(page);
  await press(page, ASK, 'Reset to template');
  await expect(toast(page)).toContainText('Reset to Sunday Service.');
  const rows = page.locator('.v3-ws-list > li');
  await expect(rows.filter({ hasText: 'Pre-service' })).toBeVisible();
  await expect(rows.filter({ hasText: 'Runsheet Huddle' }).locator('.v3-act-h')).toContainText('8:00');
  await expect(rows.filter({ hasText: 'Fast Songs' })).toContainText('9:15');
});

test('offline it says it needs a connection', async ({ page }) => {
  await open(page, 'R309-reset-offline', 390);
  await menu(page);
  await expect(line(page)).toContainText('Needs a connection');
  await expect(line(page)).toBeDisabled();
});

for (const [who, scene] of [['a viewer', 'viewer'], ['a template', 'template'], ['a campus without a default template', 'no-template']]) {
  test(`${who} does not have it`, async ({ page }) => {
    await open(page, 'R309-reset-' + scene, 390);
    await page.waitForTimeout(3000);
    await menu(page);
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(line(page)).toHaveCount(0);
  });
}
