import { expect, type Page } from 'playwright/test';

/** R1's "Add and convert" scenes. S255-before is one of the Timeline's fixtures. */
export const SCENES = [
  'S255-before',
  'S255-row-menu',
  'S255-heading-menu',
  'S255-convert',
  'S255-convert-example',
  'S255-convert-over',
  'S255-convert-none',
  'S255-convert-plain',
  'S255-convert-long',
  'S255-timing',
  'S255-timing-length',
  'S255-timing-none',
  'S255-timing-bad',
  'S255-editor',
  'S255-delete',
];

/** What shows that a scene has played its own opening steps. */
function drawn(page: Page, id: string) {
  if (id.endsWith('-menu')) return page.getByRole('menu');
  if (id === 'S255-editor') return page.locator('.v3-ed');
  if (/-(convert|timing|delete)/.test(id)) return page.getByRole('dialog');
  return page.locator('.v3-ws-list > li.v3-ws-item').first();
}

/** Opens a fixture and waits until it is drawn, its fonts too. */
export async function openScene(page: Page, id: string) {
  await page.goto(`/dev/v3/${id}`);
  await expect(drawn(page, id)).toBeVisible();
  // The dev server's own badge floats over the page and would cover a row.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
}
