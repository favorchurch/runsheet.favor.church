/**
 * Issue 542, D5 on the real screens: every way out asks while something is unsaved, and keeps it on Keep editing.
 * One test per way out.
 */
import type { Page } from 'playwright/test';
import { compare, editor, expand, expect, flow, openEditor, row, table, tableBar, test, typeMinutes, versions, view, writes, type Route, type Screens } from './screens';

const question = (page: Page, name: string) => page.getByRole('dialog', { name });
const address = (page: Page) => {
  const url = new URL(page.url());
  return url.pathname + url.search;
};
const TITLE = 'Welcome and prayer';

/** One change in the Table's draft. */
async function draftInTable(page: Page) {
  await view(page, 'Table').click();
  await expect(table(page)).toBeVisible();
  await typeMinutes(page, 'Welcome', '7');
  await expect(tableBar(page).getByRole('status')).toHaveText('1 change not saved');
}

/** `leave` asks; Keep editing leaves the page, the draft and Rock as they were. */
async function tableAsks(page: Page, screens: Screens, leave: () => Promise<unknown>) {
  const here = address(page);
  await leave();
  const dialog = question(page, 'Save 1 change?');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => address(page)).toBe(here);
  await expect(tableBar(page).getByRole('status')).toHaveText('1 change not saved');
  expect(writes(), screens.sent().join('\n')).toEqual([]);
  expect(screens.saves()).toBe(0);
}

/** The same for the editor's draft. */
async function editorAsks(page: Page, screens: Screens, leave: () => Promise<unknown>) {
  await openEditor(page, 'Welcome');
  await editor(page).getByRole('textbox', { name: 'Title' }).fill(TITLE);
  await leave();
  const dialog = question(page, 'Save changes to Welcome?');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(editor(page).getByRole('textbox', { name: 'Title' })).toHaveValue(TITLE);
  expect(writes(), screens.sent().join('\n')).toEqual([]);
  expect(screens.saves()).toBe(0);
}

const moreActions = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

test('header Back asks', async ({ page, screens }) => {
  await screens.open('/services');
  await draftInTable(page);
  await tableAsks(page, screens, () => page.getByRole('link', { name: /^Back to / }).click());
});

test('browser Back asks', async ({ page, screens }) => {
  await screens.open('/services');
  // A step taken in the app, so that there is a page of it to go Back to: a service of the same day would not ask.
  await page.locator('.v3-rail').getByRole('link', { name: 'Services', exact: true }).click();
  await expect(page).toHaveURL(/\/services$/);
  await page.goBack();
  await expect(flow(page)).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/services$/);
  await page.locator('a[href^="/services/"]').first().click();
  await expect(flow(page)).toBeVisible();
  await draftInTable(page);
  await tableAsks(page, screens, () => page.goBack());
});

test('switching Cards and Table asks; Discard switches and sends nothing', async ({ page, screens }) => {
  await screens.open('/services');
  await draftInTable(page);
  await tableAsks(page, screens, () => view(page, 'Cards').click());

  await view(page, 'Cards').click();
  await question(page, 'Save 1 change?').getByRole('button', { name: 'Discard' }).click();
  await expect(flow(page)).toBeVisible();
  expect(writes()).toEqual([]);
});

test('Save in the question stores, then goes where the person was going', async ({ page, screens }) => {
  await screens.open('/runsheet');
  await draftInTable(page);
  await view(page, 'Cards').click();
  await question(page, 'Save 1 change?').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(flow(page)).toBeVisible();
  await expect.poll(() => versions.length).toBe(1);
  expect(screens.saves()).toBe(1);
});

test('Compare asks', async ({ page, screens }) => {
  await screens.open('/services');
  await draftInTable(page);
  await tableAsks(page, screens, () => moreActions(page, 'Compare'));
});

test('the service picker asks nothing: the draft waits in its service (issue 670)', async ({ page, screens }) => {
  await screens.open('/runsheet');
  await draftInTable(page);
  await page.getByRole('button', { name: /Choose another service today$/ }).click();
  await page.getByRole('menuitemradio', { name: /11:00 PM|11PM/ }).click();
  await expect(page.getByRole('link', { name: '9PM, unsaved changes' })).toBeVisible();
  await expect(page.getByRole('link', { name: '11PM', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes(), screens.sent().join('\n')).toEqual([]);
});

for (const route of ['/services', '/runsheet'] as const satisfies readonly Route[]) {
  test(`a nav link on ${route} asks`, async ({ page, screens }) => {
    await screens.open(route);
    await draftInTable(page);
    await tableAsks(page, screens, () => page.locator('.v3-rail').getByRole('link', { name: 'Roster' }).click());
  });
}

test('sign out asks', async ({ page, screens }) => {
  await screens.open('/services');
  await draftInTable(page);
  await tableAsks(page, screens, async () => {
    await page.locator('.v3-rail').getByRole('button', { name: /^Account: / }).click();
    await page.getByRole('link', { name: 'Sign out' }).click();
  });
});

test('Version history asks', async ({ page, screens }) => {
  await screens.open('/services');
  await draftInTable(page);
  await tableAsks(page, screens, () => moreActions(page, 'Version history'));
});

test('Share asks', async ({ page, screens }) => {
  await screens.open('/services');
  await draftInTable(page);
  await tableAsks(page, screens, () => page.getByRole('button', { name: 'Share', exact: true }).click());
});

test('Export PDF asks', async ({ page, screens }) => {
  await screens.open('/services');
  await draftInTable(page);
  await tableAsks(page, screens, () => moreActions(page, 'Export PDF'));
});

test('X in the editor asks', async ({ page, screens }) => {
  await screens.open('/services');
  await editorAsks(page, screens, () => editor(page).getByRole('button', { name: 'Close editor' }).click());
});

test('Escape in the editor asks', async ({ page, screens }) => {
  await screens.open('/services');
  await editorAsks(page, screens, () => editor(page).getByRole('textbox', { name: 'Title' }).press('Escape'));
});

test('the scrim beside the editor asks', async ({ page, screens }) => {
  // Between 600 and 1179 the editor is a panel beside a scrim.
  await page.setViewportSize({ width: 820, height: 1180 });
  await screens.open('/services');
  await editorAsks(page, screens, () => page.locator('.v3-ed-scrim').click({ position: { x: 20, y: 300 } }));
});

test("another activity's Edit asks", async ({ page, screens }) => {
  await screens.open('/services');
  await editorAsks(page, screens, async () => {
    await expand(page, 'Praise');
    await row(page, 'Praise').getByRole('button', { name: 'Edit', exact: true }).click();
  });
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('Done closes a typed cell with no question, and browser Back then asks', async ({ page, screens }) => {
    await screens.open('/services');
    // A step of the app to go Back over: the Table is a view of its own.
    await view(page, 'Table').tap();
    await expect(table(page)).toBeVisible();
    const box = table(page).getByRole('textbox', { name: 'Duration, Welcome' });
    const cell = box.locator('xpath=ancestor::td[1]');
    await cell.tap();
    await expect(cell).toHaveAttribute('data-selected', '');
    await cell.tap();
    await expect(page.locator('.v3-cb')).toBeVisible();
    await box.fill('7');
    // Done stands over the tab bar: its press must not reach the tab under it.
    await page.evaluate(() => {
      const record = window as unknown as { linkPresses: number };
      record.linkPresses = 0;
      document.addEventListener('click', (event) => {
        if ((event.target as Element).closest('a')) record.linkPresses += 1;
      });
    });
    await page.locator('.v3-cb-done').tap();
    await expect(page.locator('.v3-cb')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { linkPresses: number }).linkPresses)).toBe(0);
    await expect(tableBar(page).getByRole('status')).toHaveText('1 change not saved');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await tableAsks(page, screens, () => page.goBack());
  });
});

test('closing the tab warns only while something is unsaved', async ({ page, screens }) => {
  await screens.open('/services');
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await warns()).toBe(false);
  await draftInTable(page);
  expect(await warns()).toBe(true);
  expect(writes()).toEqual([]);
});
