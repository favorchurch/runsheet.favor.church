import path from 'path';
import { expect, test, type Page } from 'playwright/test';

const SHOTS = path.resolve(__dirname, '../../.scratch/start-time-309/shots');
const HEIGHT: Record<number, number> = { 360: 780, 390: 844, 820: 1180, 1440: 900 };

async function open(page: Page, scene: string, width: number) {
  await page.setViewportSize({ width, height: HEIGHT[width] });
  await page.goto('/dev/v3/' + scene);
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => Object.keys(document.querySelector('[aria-label="More actions"]') ?? {}).some((key) => key.startsWith('__reactProps')));
}
const menu = (page: Page) => page.getByRole('button', { name: 'More actions', exact: true }).click();
const line = (page: Page) => page.getByRole('menuitem', { name: /^Change start time/ });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Prep start time' });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${test.info().project.name}-${name}.png`), animations: 'disabled' });
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

for (const width of [360, 390, 820, 1440]) {
  test(`at ${width} the menu line opens the prep sheet, and Save moves the first activity`, async ({ page }) => {
    await open(page, 'F543-d', width);
    await menu(page);
    await expect(line(page)).toBeInViewport({ ratio: 1 });
    await fits(page);
    await shot(page, `menu-${width}`);
    await line(page).click();
    await expect(sheet(page)).toBeVisible();
    await fits(page);
    await shot(page, `sheet-${width}`);
    await page.getByLabel(/^Prep starts/).fill('07:30');
    await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator('.v3-toast')).toContainText('Prep starts 7:30 AM');
    await expect(page.locator('.v3-ws-list > li .v3-act-h').first()).toContainText('7:30');
  });
}

test('offline it says it needs a connection', async ({ page }) => {
  await open(page, 'F543-d-offline', 390);
  await menu(page);
  await expect(line(page)).toContainText('Needs a connection');
  await expect(line(page)).toBeDisabled();
  await shot(page, 'offline-390');
});

for (const [who, scene] of [['a viewer', 'F543-d-viewer'], ['a template', 'F543-d-template']]) {
  test(`${who} does not have it`, async ({ page }) => {
    await open(page, scene, 390);
    await menu(page);
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(line(page)).toHaveCount(0);
  });
}

test('by keyboard: Enter on the line opens the sheet, and Escape gives the menu button back its focus', async ({ page }) => {
  await open(page, 'F543-d-table', 1440);
  await page.getByRole('button', { name: 'More actions', exact: true }).focus();
  await page.keyboard.press('Enter');
  await line(page).focus();
  await page.keyboard.press('Enter');
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More actions', exact: true })).toBeFocused();
});
