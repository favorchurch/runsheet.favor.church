import fs from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/* Issue 543 A: the nine "A ..." checks of the stamped design on the built screens, and the pictures of every a scene. */

// The committed pictures are rewritten only on request, so an ordinary run leaves the tree clean.
const SHOTS_DIR = path.resolve(
  __dirname,
  process.env.COPY_SAVE_SHOTS === '1' ? '../../docs/v3/543-four-additions-build/copy' : '../../.scratch/four-additions-543-copy/shots',
);
const HEIGHT_FOR: Record<number, number> = { 390: 844, 820: 1180, 1440: 900 };
const ENTRY = 'Copy rows from another service';

const sheet = (page: Page) => page.getByRole('dialog', { name: ENTRY });
const toast = (page: Page) => page.locator('.v3-toast');
const rows = (page: Page) => page.locator('.v3-ws-list > li .v3-act-h');

async function open(page: Page, scene: string, width = 390) {
  await page.setViewportSize({ width, height: HEIGHT_FOR[width] });
  await page.goto('/dev/v3/F543-' + scene);
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  // The scene has made every press that leads to it.
  await expect(page.locator('html[data-copy-from-ready]')).toHaveCount(1, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** The menu and the sheet come in with a short move: measure and read them once they stand still. */
const still = (page: Page) => page.waitForTimeout(500);

/** From the runsheet, by hand: the menu, 6 December, every row, and the preview. */
async function toPreview(page: Page, width = 390) {
  await open(page, 'a', width);
  await page.getByRole('button', { name: 'More actions', exact: true }).first().click();
  await page.getByRole('menuitem', { name: ENTRY }).click();
  await sheet(page).getByRole('button', { name: /9:00 AM · Sun 6 Dec/ }).click();
  await sheet(page).getByRole('checkbox', { name: /^All \d+ rows/ }).check();
  await sheet(page).getByRole('button', { name: 'Preview copy' }).click();
  await expect(sheet(page).getByRole('button', { name: 'Copy rows' })).toBeVisible();
}

for (const scene of ['a-menu', 'a-menu-unsaved', 'a-menu-offline']) {
  const name = scene.slice(2);
  test(`A menu keeps 8 px from both edges, ${scene}`, async ({ page }) => {
    await open(page, scene);
    await expect(page.getByRole('menuitem', { name: new RegExp(`^${ENTRY}`) })).toBeVisible();
    await still(page);
    const box = (await page.getByRole('menu').boundingBox())!;
    expect(box.x, name).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width, name).toBeLessThanOrEqual(382);
  });

  test(`A menu labels stay on one line, ${scene}`, async ({ page }) => {
    await open(page, scene);
    await expect(page.getByRole('menuitem', { name: new RegExp(`^${ENTRY}`) })).toBeVisible();
    await still(page);
    const tall = await page.getByRole('menuitem').evaluateAll((items) => items.filter((item) => (item as HTMLElement).offsetHeight > 48).length);
    // Offline, the two longest reasons go under their labels.
    expect(tall).toBeLessThanOrEqual(scene === 'a-menu-offline' ? 2 : 0);
  });
}

test('A new rows say where they land', async ({ page }) => {
  await toPreview(page);
  await expect(sheet(page)).toContainText(/Row 14, starts \d{1,2}:\d{2} [AP]M/);
});

test('A songs show by title, never by number', async ({ page }) => {
  await toPreview(page);
  await expect(sheet(page)).toContainText('Anchor of My Soul');
  await expect(sheet(page)).not.toContainText(/Song #\d/);
});

test('A done says what happened', async ({ page }) => {
  await toPreview(page);
  await sheet(page).getByRole('button', { name: 'Copy rows' }).click();
  await expect(toast(page)).toContainText('2 added at the end, 1 updated.');
});

test('Undo in the message takes the copy back', async ({ page }) => {
  await toPreview(page);
  const before = await rows(page).count();
  await sheet(page).getByRole('button', { name: 'Copy rows' }).click();
  await expect(rows(page)).toHaveCount(before + 2);
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(before);
});

const barButton = (page: Page, name: 'Undo' | 'Redo') => page.locator('.v3-wsbar').getByRole('button', { name, exact: true });
const view = (page: Page, name: 'Cards' | 'Table') => page.getByRole('group', { name: 'View' }).getByRole('button', { name });

/** Copies by hand. Gives the rows as Cards shows them before and after. */
async function copied(page: Page) {
  await toPreview(page, 1440);
  const before = await rows(page).allInnerTexts();
  await sheet(page).getByRole('button', { name: 'Copy rows' }).click();
  await expect(rows(page)).toHaveCount(before.length + 2);
  await expect(barButton(page, 'Undo')).toBeEnabled();
  return { before, after: await rows(page).allInnerTexts() };
}

test('Undo and Redo of a copy in Cards', async ({ page }) => {
  const { before, after } = await copied(page);
  await barButton(page, 'Undo').click();
  await expect.poll(() => rows(page).allInnerTexts()).toEqual(before);
  await expect(barButton(page, 'Undo')).toBeDisabled();
  await barButton(page, 'Redo').click();
  await expect.poll(() => rows(page).allInnerTexts()).toEqual(after);
  await expect(barButton(page, 'Redo')).toBeDisabled();
  await expect(barButton(page, 'Undo')).toBeEnabled();
});

const waiting = (page: Page) => page.locator('.v3-dbar-msg');
const titleBox = (page: Page, row: number) => page.getByRole('textbox', { name: `Activity title, row ${row}`, exact: true });

test('Undo of a copy in the Table', async ({ page }) => {
  const { after } = await copied(page);
  await view(page, 'Table').click();
  // In the Table a step waits for Save: the two new rows to delete and the one value to put back.
  await barButton(page, 'Undo').click();
  await expect(waiting(page)).toContainText('3 changes not saved');
  // While it waits, a further Undo takes it back, and the copy is the step to undo again.
  await barButton(page, 'Undo').click();
  await expect(page.getByText(/changes? not saved/)).toHaveCount(0);
  await expect(barButton(page, 'Undo')).toBeEnabled();
  await view(page, 'Cards').click();
  await expect.poll(() => rows(page).allInnerTexts()).toEqual(after);
});

test('Redo of a copy in the Table', async ({ page }) => {
  const { before } = await copied(page);
  await barButton(page, 'Undo').click();
  await expect.poll(() => rows(page).allInnerTexts()).toEqual(before);
  await view(page, 'Table').click();
  await expect(titleBox(page, 13)).toBeVisible();
  await expect(titleBox(page, 14)).toHaveCount(0);
  // The two rows and the value come in again, waiting for Save.
  await barButton(page, 'Redo').click();
  await expect(waiting(page)).toContainText('3 changes not saved');
  await expect(titleBox(page, 14)).toHaveValue('Baptism Video');
  await expect(titleBox(page, 15)).toHaveValue('Prayer for Families');
});

/** Each scene as the stamped pictures name it, and words that show it has arrived. */
const SCENES: Array<[string, string | null]> = [
  ['a', null],
  ['a-menu', ENTRY],
  ['a-menu-unsaved', 'Save first'],
  ['a-menu-offline', 'Needs a connection'],
  ['a-menu-viewer', 'Export PDF'],
  ['a-service', 'Same day'],
  ['a-service-loading', 'Loading services'],
  ['a-service-error', 'Could not load services.'],
  ['a-service-none', 'There is no other service to copy from.'],
  ['a-rows', 'Rows (5 selected)'],
  ['a-rows-loading', 'Loading rows'],
  ['a-rows-error', 'Could not load this service.'],
  ['a-review', '2 new, 1 updated, 3 kept as they are'],
  ['a-review-classic', '2 new, 1 updated, 3 kept as they are'],
  ['a-review-live', 'This service is live.'],
  ['a-busy', 'Copying'],
  ['a-part', 'Not everything was copied.'],
];

test('pictures of every a scene', async ({ page, browserName }) => {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const width of [390, 820, 1440]) {
    for (const [scene, words] of SCENES) {
      await open(page, scene, width);
      if (words) await expect(page.getByText(words, { exact: false }).last()).toBeVisible();
      await still(page);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide, `${scene} at ${width} is no wider than the screen`).toBeLessThanOrEqual(0);
      // One engine's pictures are kept: WebKit's run is the same checks.
      if (browserName === 'chromium') await page.screenshot({ path: path.join(SHOTS_DIR, `${scene}-${width}.png`), animations: 'disabled' });
    }
  }
  expect(errors).toEqual([]);
});
