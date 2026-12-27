/**
 * Issue 542: a space typed in a rich text cell is still there after the letter typed next is corrected, although the
 * draft counts the cell as unchanged in between. In the Table and in the Cards editor, with real keys.
 */
import type { Locator, Page } from 'playwright/test';
import { editor, expect, openEditor, rock, table, tableBar, test, versions, view, type Screens, type Services } from './screens';

/** "MC2" as Welcome's team note. */
const open = (screens: Screens) => screens.open('/services', (services) => rock.set(services.here * 100 + 1, 'AUDIO', 'MC2'));
const stored = (services: Services) => rock.value(services.here * 100 + 1, 'AUDIO')?.replace(/<[^>]*>/g, '');

/** " a", Backspace, "nd" with the caret at the end of the text. */
async function correct(page: Page, box: Locator) {
  await expect(box).toBeFocused();
  // Issue 552: the editor's own focus timer can move the caret just after it opens.
  await page.waitForTimeout(300);
  await page.keyboard.type(' a', { delay: 50 });
  await page.keyboard.press('Backspace');
  await page.keyboard.type('nd', { delay: 50 });
  await expect(box).toHaveText('MC2 nd', { useInnerText: true });
}

test('the Table: a corrected letter keeps the space before it', async ({ page, screens }) => {
  const services = await open(screens);
  await view(page, 'Table').click();
  await expect(table(page)).toBeVisible();
  const box = table(page).getByRole('textbox', { name: 'Audio, Welcome' });
  await box.locator('xpath=ancestor::td[1]').click();
  await page.keyboard.press('F2');
  await expect(table(page).locator('.v3-rte-c')).toBeVisible();
  await correct(page, box);

  await tableBar(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(tableBar(page).getByRole('status')).toHaveText('Saved');
  expect(versions).toHaveLength(1);
  expect(stored(services)).toBe('MC2 nd');
});

test('the Cards editor: a corrected letter keeps the space before it', async ({ page, screens }) => {
  const services = await open(screens);
  await openEditor(page, 'Welcome');
  const box = editor(page).getByRole('textbox', { name: 'Audio' });
  // A press right of the text puts the caret at its end.
  const line = box.locator('p').first();
  await line.scrollIntoViewIfNeeded();
  const size = (await line.boundingBox())!;
  await line.click({ position: { x: size.width - 2, y: size.height / 2 } });
  await correct(page, box);

  await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(() => versions.length).toBe(1);
  expect(stored(services)).toBe('MC2 nd');
});
