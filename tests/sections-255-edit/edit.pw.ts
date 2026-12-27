import { expect, test, type Page } from 'playwright/test';
import { openScene, SCENES } from './ready';

/* Runsheet 255: the section sheet, menus and editor in a real browser. Made-up rows, nothing leaves the page. */

const heading = (page: Page, title: string) => page.locator('.v3-ws-list > li.v3-sec', { has: page.getByText(title, { exact: true }) });
const sheet = (page: Page) => page.getByRole('dialog');

/** Every request that could write, from the moment the page is drawn. */
function writes(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.method() !== 'HEAD') seen.push(`${request.method()} ${request.url()}`);
  });
  return seen;
}

for (const width of [360, 390, 820, 1440]) {
  test.describe(`at ${width}`, () => {
    test.use({ viewport: { width, height: width < 600 ? 844 : width === 820 ? 1180 : 900 } });
    for (const id of SCENES) {
      test(`${id} does not scroll sideways`, async ({ page }) => {
        await openScene(page, id);
        const over = await page.evaluate(() => [
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ...Array.from(document.querySelectorAll('.v3-sheet-b'), (body) => body.scrollWidth - body.clientWidth),
        ]);
        expect(Math.max(...over)).toBeLessThanOrEqual(0);
      });
    }
  });
}

/* Condition 4: the sheet opens with keyboard focus on the selected option, for each of the three. */
for (const [id, option] of [
  ['S255-timing', 'Ends at'],
  ['S255-timing-length', 'Length'],
  ['S255-timing-none', 'No set time'],
]) {
  test(`${id} opens with focus on ${option}`, async ({ page }) => {
    await openScene(page, id);
    await expect(sheet(page).getByRole('button', { name: option })).toBeFocused();
  });
}

test('the sheet opened from More has focus on the selected option', async ({ page }) => {
  await openScene(page, 'S255-heading-menu');
  await page.getByRole('menuitem', { name: 'Section timing' }).click();
  await expect(sheet(page).getByRole('button', { name: 'Ends at' })).toBeFocused();
});

test('convert from More sends nothing, stores on its own press and is taken back from the toast', async ({ page }) => {
  await openScene(page, 'S255-row-menu');
  const sent = writes(page);
  await page.getByRole('menuitem', { name: 'Convert to section' }).click();
  await expect(sheet(page).getByLabel('Ends at', { exact: true }).and(page.locator('input'))).toHaveValue('09:15');
  await expect(heading(page, 'Fast Songs')).toHaveCount(0);
  await sheet(page).getByRole('button', { name: 'Convert to section' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(heading(page, 'Fast Songs')).toHaveCount(1);
  await expect(heading(page, 'After Fast Songs')).toHaveCount(1);
  await page.locator('.v3-ws-toast-act').click();
  await expect(heading(page, 'Fast Songs')).toHaveCount(0);
  await expect(heading(page, 'After Fast Songs')).toHaveCount(0);
  expect(sent).toEqual([]);
});

test('a row with no songs under it moves nothing until the next heading is unticked (condition 1)', async ({ page }) => {
  await openScene(page, 'S255-convert-plain');
  await expect(sheet(page)).toContainText('3 min free. Activities total 0 min. Later activities keep their times.');
  await sheet(page).getByRole('checkbox', { name: 'Start the next section at Slow Songs' }).uncheck();
  await expect(sheet(page)).toContainText('Slow Songs and what follows start 3 min earlier, 9:15 AM.');
});

test('an end before the start cannot be saved', async ({ page }) => {
  await openScene(page, 'S255-timing-bad');
  await expect(sheet(page)).toContainText('Enter a time after 9:00 AM.');
  await expect(sheet(page).getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('a new section from Add row is a draft with Title and Timing, and Cancel leaves nothing', async ({ page }) => {
  await page.goto('/dev/v3/S255-timeline');
  await expect(page.locator('.v3-ws-list > li.v3-ws-item').first()).toBeVisible();
  const sent = writes(page);
  await page.getByRole('button', { name: 'Add row' }).click();
  await page.getByRole('menuitem', { name: 'Section' }).click();
  const editor = page.locator('.v3-ed');
  await expect(editor.getByRole('heading', { level: 2 })).toHaveText('New section');
  await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('New section');
  await expect(editor.getByText('Duration')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await expect(heading(page, 'New section')).toHaveCount(0);
  expect(sent).toEqual([]);
});

test('delete asks about a section and says what stays', async ({ page }) => {
  await openScene(page, 'S255-delete');
  await expect(page.getByRole('dialog', { name: 'Delete this section?' })).toContainText('The activities under it stay.');
});
