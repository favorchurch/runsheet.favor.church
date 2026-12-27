import { expect, type Page } from 'playwright/test';

export const SCENES = ['S255-bulk', 'S255-bulk-over', 'S255-bulk-viewer', 'S255-bulk-menu'];

/** Waits until React has the Table's bar: the server's HTML is visible before React takes it over. */
export async function barReady(page: Page) {
  await page.locator('.v3-bk-foot').waitFor({ state: 'visible' });
  await page.waitForFunction(() => Object.keys(document.querySelector('.v3-bk-foot') ?? {}).some((key) => key.startsWith('__reactProps$')));
}

/** Opens a Table fixture and waits until React has it, its fonts too, and the menu it opens by itself. */
export async function openScene(page: Page, id: string) {
  await page.goto(`/dev/v3/${id}`);
  await barReady(page);
  if (id === 'S255-bulk-menu') await expect(page.locator('.v3-bk-menu')).toBeVisible();
  // The dev server's own badge floats over the page and would cover a row.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
}
