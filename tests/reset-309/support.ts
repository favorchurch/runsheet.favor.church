import { expect, type Page } from 'playwright/test';

export const HEIGHT: Record<number, number> = { 360: 780, 390: 844, 820: 1180, 1440: 900 };

export async function open(page: Page, scene: string, width: number) {
  await page.setViewportSize({ width, height: HEIGHT[width] });
  await page.goto('/dev/v3/' + scene);
  await settled(page);
}
export async function settled(page: Page) {
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => Object.keys(document.querySelector('[aria-label="More actions"]') ?? {}).some((key) => key.startsWith('__reactProps')));
}
export const menu = (page: Page) => page.getByRole('button', { name: 'More actions', exact: true }).click();
export const line = (page: Page) => page.getByRole('menuitem', { name: /^Reset to template/ });
export const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
export const press = (page: Page, sheet: string, name: string) => dialog(page, sheet).getByRole('button', { name, exact: true }).click();
export const toast = (page: Page) => page.locator('.v3-toast').filter({ hasNotText: /^$/ }).last();
/** The menu's items follow what is known, so the line comes to an open menu too. */
export async function openSheet(page: Page) {
  await menu(page);
  await line(page).click();
  await expect(dialog(page, 'Reset to template?').getByText('Replaced')).toBeVisible();
}
export const titles = (page: Page) => page.locator('.v3-ws-list > li .v3-act-title').allInnerTexts();
export const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
