import { expect, type Page } from 'playwright/test';

/** Opens a fixture and waits until it is drawn: its rows (or the template list), and the fonts. */
export async function openScene(page: Page, id: string) {
  await page.goto(`/dev/v3/${id}`);
  if (id === 'S255-templates') await expect(page.getByText('Sunday with sections')).toBeVisible();
  else await expect(page.locator('.v3-ws-list > li.v3-ws-item').first()).toBeVisible();
  // The dev server's own badge floats over the page and would cover a row.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
}
