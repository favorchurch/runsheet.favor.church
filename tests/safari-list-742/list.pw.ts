import { expect, type Page } from 'playwright/test';
import { test } from '../songs-669/browser';

/**
 * Issue 742: in Safari and on an iPhone, a text that ends with a list replaced the page with "Something went wrong"
 * once its editor took the focus from a command. MC2's Detail is a line of text, then a list with bold words.
 */
const HERE = '/dev/v3/S670-tabs';

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

const detail = (page: Page, activity: string) => page.getByRole('textbox', { name: 'Detail, ' + activity });

async function openCell(page: Page, activity: string) {
  const cell = page.locator('td', { has: detail(page, activity) });
  await cell.scrollIntoViewIfNeeded();
  await cell.click({ position: { x: 12, y: 12 } });
  await expect(cell).toHaveAttribute('data-selected', '');
  await page.keyboard.press('F2');
}

test('Table: a cell that ends with a list opens, and takes typing', async ({ page }) => {
  await page.goto(HERE + '?view=bulk');
  await openCell(page, 'MC2');
  await expect(detail(page, 'MC2')).toBeFocused();
  await expect(page.locator('.v3-dbar-msg').filter({ hasText: 'change' })).toHaveCount(0);
  await page.keyboard.type('Kept');
  // At the end of the last item, not on a line of its own after the list.
  await expect(detail(page, 'MC2').locator('li').last()).toContainText(/Kept$/);
  await expect(detail(page, 'MC2').locator('li')).toHaveCount(3);
  await expect(page.locator('.v3-dbar-msg')).toContainText('1 change');
});

test('Edit activity: a format tool pressed before the text has the focus works', async ({ page }) => {
  await page.goto(HERE);
  const row = page.locator('.v3-ws-list > li.v3-ws-item').filter({ has: page.getByText('MC2', { exact: true }) });
  await row.locator('.v3-act-h').click();
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = page.locator('.v3-ed');
  await expect(editor.locator('.v3-ed-detail li')).toHaveCount(3);
  await editor.locator('.v3-ed-detail').getByRole('button', { name: 'Bold' }).click();
  await expect(editor.locator('.v3-ed-detail .ProseMirror')).toBeFocused();
  await expect(editor.locator('.v3-ed-detail li')).toHaveCount(3);
});
