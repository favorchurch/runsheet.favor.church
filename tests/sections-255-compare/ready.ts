import { expect, type Page } from 'playwright/test';

/** Opens a compare fixture and waits until every service in it has been read. */
export async function openCompare(page: Page, id: string, services: number) {
  await page.goto(`/dev/v3/${id}`);
  await expect(page.locator('.v3-cmp-tb thead th')).toHaveCount(services + 1);
  await expect(page.locator('.v3-cmp-sk, .v3-cmp-spin')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}
