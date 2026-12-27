/**
 * Issue 542: the 21 checks of the design (evidence/checks.json of the stamped folder), on the built screens,
 * under the names they have there. All but the viewer's run on the real routes over the fake Rock. The design's
 * mock moved between scenes; here each check makes its own draft. What happened is written to
 * docs/v3/542-save-cancel-build/checks-<browser>.json.
 */
import fs from 'fs';
import path from 'path';
import type { Page } from 'playwright/test';
import { openScene } from './scenes';
import { editor, expect, flow, openEditor, rock, row, table, tableBar, test, typeMinutes, versions, view, writes, type Screens } from './screens';

const OUT = path.resolve(__dirname, '../../docs/v3/542-save-cancel-build');
const errors: string[] = [];

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => errors.push(error.message));
});
// Written after each test: a failure starts a new worker, which would lose what was held in memory.
test.afterEach(({ browserName }, info) => {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `checks-${browserName}.json`);
  const held: Array<{ name: string; pass: boolean }> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const results = [...held.filter((one) => one.name !== info.title), { name: info.title, pass: info.status === 'passed' }];
  fs.writeFileSync(file, JSON.stringify(results, null, 1) + '\n');
});

const status = (page: Page) => tableBar(page).getByRole('status');
/** The bar is there for a screen reader only while there is something to say. */
const bar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });
const question = (page: Page, name: string) => page.getByRole('dialog', { name });
const press = (page: Page, name: string) => tableBar(page).getByRole('button', { name, exact: true }).click();
const welcome = (page: Page) => table(page).getByRole('textbox', { name: 'Duration, Welcome' });
const discardedUndo = (page: Page) => page.locator('.v3-toast').filter({ hasText: 'discarded' }).getByRole('button', { name: 'Undo' });
const nothingSent = (screens: Screens) => {
  expect(writes(), screens.sent().join('\n')).toEqual([]);
  expect(screens.saves()).toBe(0);
};

/** One change in the Table's draft. */
async function draftInTable(page: Page, screens: Screens) {
  const services = await screens.open('/services');
  await view(page, 'Table').click();
  await expect(table(page)).toBeVisible();
  await typeMinutes(page, 'Welcome', '7');
  await expect(status(page)).toHaveText('1 change not saved');
  return services;
}

/** Holds every Save on its way until the returned function is called. */
async function holdSave(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((done) => (release = done));
  await page.route(
    () => true,
    async (route) => {
      if (route.request().postData()?.includes('"saveKey"')) await gate;
      await route.fallback();
    },
  );
  return release;
}

/** Someone else stores the same cell, then Save is pressed: the Review opens. */
async function intoReview(page: Page, screens: Screens) {
  const services = await draftInTable(page, screens);
  rock.set(services.here * 100 + 1, 'DURATION', '9');
  await press(page, 'Save');
  await expect(question(page, '1 change to review')).toBeVisible();
  return services;
}

/** One change in the editor's draft. */
async function draftInEditor(page: Page, screens: Screens) {
  await screens.open('/services');
  await openEditor(page, 'Welcome');
  await editor(page).getByRole('textbox', { name: 'Title' }).fill('Welcome and prayer');
}

test('Table: Save shows Saving', async ({ page, screens }) => {
  await draftInTable(page, screens);
  const release = await holdSave(page);
  await press(page, 'Save');
  await expect(status(page)).toHaveText('Saving 1 change');
  await expect(tableBar(page).getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(versions).toHaveLength(0);
  release();
  await expect(status(page)).toHaveText('Saved');
});

test('Table: Saving ends in Saved', async ({ page, screens }) => {
  const services = await draftInTable(page, screens);
  await press(page, 'Save');
  await expect(status(page)).toHaveText('Saved');
  await expect.poll(() => versions.length).toBe(1);
  expect(screens.saves()).toBe(1);
  expect(rock.value(services.here * 100 + 1, 'DURATION')).toBe('7');
});

test('Table: Saved bar leaves by itself', async ({ page, screens }) => {
  await draftInTable(page, screens);
  await press(page, 'Save');
  await expect(status(page)).toHaveText('Saved');
  await expect(bar(page)).toHaveCount(0);
  await expect(status(page)).toHaveText('');
});

test('Table: Cards button with changes asks first', async ({ page, screens }) => {
  await draftInTable(page, screens);
  await view(page, 'Cards').click();
  await expect(question(page, 'Save 1 change?')).toBeVisible();
  nothingSent(screens);
});

test('Leaving: Keep editing returns', async ({ page, screens }) => {
  await draftInTable(page, screens);
  await view(page, 'Cards').click();
  await question(page, 'Save 1 change?').getByRole('button', { name: 'Keep editing' }).click();
  await expect(question(page, 'Save 1 change?')).toHaveCount(0);
  await expect(welcome(page)).toHaveValue('7');
  await expect(status(page)).toHaveText('1 change not saved');
});

test('Table: side nav link with changes asks first', async ({ page, screens }) => {
  await draftInTable(page, screens);
  await page.locator('.v3-rail').getByRole('link', { name: 'Roster' }).click();
  await expect(question(page, 'Save 1 change?')).toBeVisible();
  nothingSent(screens);
});

test('Leaving: Discard drops the draft', async ({ page, screens }) => {
  const services = await draftInTable(page, screens);
  await page.locator('.v3-rail').getByRole('link', { name: 'Roster' }).click();
  await question(page, 'Save 1 change?').getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/roster');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe(`/services/${services.here}`);
  await expect(table(page).or(flow(page))).toBeVisible();
  if (await flow(page).isVisible()) await view(page, 'Table').click();
  // A cell takes typing only once the device has answered that it keeps no draft: only then does absence say anything.
  await welcome(page).locator('xpath=ancestor::td[1]').click();
  await page.keyboard.press('F2');
  await expect(welcome(page)).toBeEditable();
  await page.keyboard.press('Escape');
  await expect(welcome(page)).toHaveValue('5');
  await expect(question(page, 'Pick up your unsaved changes?')).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  nothingSent(screens);
});

test('Cancelled: Undo brings the draft back', async ({ page, screens }) => {
  await draftInTable(page, screens);
  await view(page, 'Cards').click();
  await question(page, 'Save 1 change?').getByRole('button', { name: 'Discard' }).click();
  await expect(flow(page)).toBeVisible();
  await discardedUndo(page).click();
  await expect(welcome(page)).toHaveValue('7');
  await expect(status(page)).toHaveText('1 change not saved');
  nothingSent(screens);
});

test('Table: Cancel', async ({ page, screens }) => {
  await draftInTable(page, screens);
  await press(page, 'Cancel');
  await expect(page.locator('.v3-toast')).toContainText('1 change discarded');
  await expect(welcome(page)).toHaveValue('5');
  await expect(bar(page)).toHaveCount(0);
  nothingSent(screens);
});

test('Conflict: Review opens both versions', async ({ page, screens }) => {
  await intoReview(page, screens);
  const dialog = question(page, '1 change to review');
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(status(page)).toContainText('1 to review');
  await press(page, 'Review');
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await expect(dialog).toContainText('7 min');
  await expect(dialog).toContainText('9 min');
});

test('Review: Save sends', async ({ page, screens }) => {
  const services = await intoReview(page, screens);
  const dialog = question(page, '1 change to review');
  await dialog.getByRole('radio').first().click();
  await dialog.getByRole('button', { name: 'Save 1 change' }).click();
  await expect(status(page)).toHaveText('Saved');
  await expect.poll(() => versions.length).toBe(1);
  expect(rock.value(services.here * 100 + 1, 'DURATION')).toBe('7');
});

test('Editor: Escape with changes asks first', async ({ page, screens }) => {
  await draftInEditor(page, screens);
  await editor(page).getByRole('textbox', { name: 'Title' }).press('Escape');
  await expect(question(page, 'Save changes to Welcome?')).toBeVisible();
  nothingSent(screens);
});

test('Editor: X with changes asks first', async ({ page, screens }) => {
  await draftInEditor(page, screens);
  await editor(page).getByRole('button', { name: 'Close editor' }).click();
  await expect(question(page, 'Save changes to Welcome?')).toBeVisible();
  nothingSent(screens);
});

test('Editor: Cancel', async ({ page, screens }) => {
  await draftInEditor(page, screens);
  await editor(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator('.v3-toast')).toContainText('Changes to Welcome discarded');
  await expect(row(page, 'Welcome')).not.toContainText('and prayer');
  nothingSent(screens);
});

test('New activity: Save', async ({ page, screens }) => {
  const services = await screens.open('/services');
  await page.getByRole('button', { name: 'Add activity' }).first().click();
  await expect(editor(page).getByRole('heading', { name: 'New activity' })).toBeVisible();
  await editor(page).getByRole('textbox', { name: 'Title' }).fill('Baby dedication');
  nothingSent(screens);
  const release = await holdSave(page);
  await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor(page).locator('button[aria-busy="true"]')).toBeVisible();
  release();
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(() => versions.length).toBe(1);
  expect(rock.rows(services.here).map((one) => one.Title)).toContain('Baby dedication');
});

test('Viewer: no bar, no Save', async ({ page }) => {
  for (const scene of ['t-readonly', 'c-readonly']) {
    await openScene(page, scene);
    await expect(page.locator('.v3-dbar')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  }
});

test('Nothing changed: no bar', async ({ page, screens }) => {
  await screens.open('/services');
  await view(page, 'Table').click();
  await expect(table(page)).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await expect(tableBar(page).getByRole('button')).toHaveCount(0);
});

for (const [width, height] of [
  [390, 844],
  [820, 1180],
  [1440, 900],
] as const) {
  test(`Bar clear of floating buttons and Add activity at ${width}`, async ({ page, screens }) => {
    await page.setViewportSize({ width, height });
    await draftInTable(page, screens);
    const found = await page.evaluate(() => {
      const over = document.querySelector('.v3-dbar')!.getBoundingClientRect();
      const boxes = (selector: string) => [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0);
      const lies = (box: DOMRect) => box.bottom > over.top + 1 && box.top < over.bottom - 1 && box.right > over.left + 1 && box.left < over.right - 1;
      const floating = [...boxes('.v3-ws-fab'), ...boxes('.tc-aa')];
      const add = boxes('.v3-bk-foot .v3-btn');
      return { floating: floating.length, add: add.length, onFloating: floating.filter(lies).length, onAdd: add.filter(lies).length, page: document.documentElement.scrollWidth };
    });
    expect(found).toMatchObject({ floating: 2, onFloating: 0, onAdd: 0 });
    expect(found.add).toBeGreaterThan(0);
    expect(found.page).toBeLessThanOrEqual(width);
  });
}

test('Page errors', () => {
  expect(errors).toEqual([]);
});
