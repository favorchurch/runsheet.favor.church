import fs from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { LOOK_KEY, type Look } from '../../src/v3/type-controls/look';
import { MAX_SIZE, serializeTypePrefs, TYPE_PREFS_KEY } from '../../src/v3/type-controls/prefs';

// The committed pictures are rewritten only on request, so an ordinary run leaves the tree clean.
const SHOTS_DIR = path.resolve(
  __dirname,
  process.env.PREP_SAVE_SHOTS === '1' ? '../../docs/v3/543-four-additions-build/prep' : '../../.scratch/four-additions-543-prep/shots',
);

/** The page ground each look paints (--bg in tokens.css). */
const GROUND: Record<Look, string> = { green: 'rgb(232, 238, 229)', classic: 'rgb(252, 252, 251)' };
const HEIGHT_FOR: Record<number, number> = { 390: 844, 820: 1180, 1440: 900 };

async function open(page: Page, scene: string, width = 390, { look = 'green', largest = false }: { look?: Look; largest?: boolean } = {}) {
  await page.setViewportSize({ width, height: HEIGHT_FOR[width] });
  // Saved as the Aa sheet saves them, before the page's own boot script reads them.
  const saved: Array<[string, string]> = [[LOOK_KEY, look], [TYPE_PREFS_KEY, serializeTypePrefs({ size: largest ? MAX_SIZE : 0, font: null })]];
  await page.goto('/dev/v3/F543-' + scene);
  const changed = await page.evaluate((entries) => {
    const was = entries.map(([key]) => window.localStorage.getItem(key));
    for (const [key, value] of entries) window.localStorage.setItem(key, value);
    return entries.some(([, value], index) => was[index] !== value);
  }, saved);
  if (changed) await page.reload();
  await settled(page);
}

async function settled(page: Page) {
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await expect(page.locator('.v3-prep').first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  // The line is in the server's HTML: a press before React has attached to it would be lost.
  await page.waitForFunction(() => {
    const line = document.querySelector('.v3-prep');
    return line !== null && Object.keys(line).some((key) => key.startsWith('__reactProps'));
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

const line = (page: Page) => page.locator('.v3-prep:visible');
const pressLine = async (page: Page) => {
  await page.locator('.v3-prep-b:visible').click();
  await expect(time(page)).toBeVisible();
};
const time = (page: Page) => page.getByLabel(/^Prep starts/);
const saveButton = (page: Page) => sheet(page).getByRole('button', { name: 'Save', exact: true });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Prep start time' });
const question = (page: Page) => page.getByRole('dialog', { name: 'Save the prep start?' });
const first = (page: Page) => page.locator('.v3-ws-list > li .v3-act-h').first().innerText();
const noDialog = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0);

test('D Save is off until the time changes', async ({ page }) => {
  await open(page, 'd');
  await pressLine(page);
  await expect(saveButton(page)).toBeDisabled();
  await time(page).fill('07:30');
  await expect(saveButton(page)).toBeEnabled();
});

test('D effect is said before saving', async ({ page }) => {
  await open(page, 'd');
  await pressLine(page);
  await time(page).fill('07:30');
  await expect(sheet(page)).toContainText('1 hr 30 min before 9:00 AM');
  await expect(sheet(page)).toContainText('All move 30 min earlier. Lengths stay the same.');
  await expect(sheet(page)).toContainText('Slow Songs');
  await expect(sheet(page)).toContainText('10:16 AM');
});

test('D Cancel changes nothing', async ({ page }) => {
  await open(page, 'd');
  const was = await first(page);
  await pressLine(page);
  await time(page).fill('07:30');
  await sheet(page).getByRole('button', { name: 'Cancel' }).click();
  await noDialog(page);
  expect(await first(page)).toBe(was);
  await expect(page.locator('.v3-toast')).toContainText('Change to the prep start discarded');
  await page.locator('.v3-toast').getByRole('button', { name: 'Undo' }).click();
  await expect(time(page)).toHaveValue('07:30');
});

test('D later than the event is refused', async ({ page }) => {
  await open(page, 'd');
  await pressLine(page);
  await time(page).fill('09:30');
  await expect(sheet(page)).toContainText('Prep starts before the service, 9:00 AM, or together with it.');
  await expect(saveButton(page)).toBeDisabled();
});

test('a classic start over 12 hours before the event is no error until the time is changed', async ({ page }) => {
  await open(page, 'd-long');
  await expect(sheet(page)).toContainText('13 hr before 4:00 PM');
  await expect(sheet(page)).not.toContainText('at most 12 hours');
  await expect(saveButton(page)).toBeDisabled();
  await time(page).fill('03:30');
  await expect(sheet(page)).toContainText('Prep can start at most 12 hours before the service, 4:00 PM.');
  await expect(saveButton(page)).toBeDisabled();
  await time(page).fill('04:00');
  await expect(saveButton(page)).toBeEnabled();
});

test('D saved: the first activity moved', async ({ page }) => {
  await open(page, 'd');
  expect(await first(page)).toContain('8:00');
  await pressLine(page);
  await time(page).fill('07:30');
  await page.keyboard.press('Enter');
  await noDialog(page);
  expect(await first(page)).toContain('7:30');
  await expect(line(page)).toContainText('1 hr 30 min before 9:00 AM');
});

test('D Undo puts it back', async ({ page }) => {
  await open(page, 'd');
  const was = await first(page);
  await pressLine(page);
  await time(page).fill('07:30');
  await page.keyboard.press('Enter');
  await expect(line(page)).toContainText('7:30 AM');
  await page.locator('.v3-toast').getByRole('button', { name: 'Undo' }).click();
  await expect(line(page)).toContainText('8:00 AM');
  await expect.poll(() => first(page)).toBe(was);
});

for (const how of ['Escape', 'Back'] as const) {
  const ask = async (page: Page) => {
    await open(page, 'd');
    const was = await first(page);
    await pressLine(page);
    await time(page).fill('07:45');
    if (how === 'Escape') await page.keyboard.press('Escape');
    else await page.goBack();
    await expect(question(page)).toBeVisible();
    return was;
  };

  test(`D ${how} with a changed time asks first`, async ({ page }) => {
    await ask(page);
    await expect(question(page)).toContainText('7:45 AM is not stored yet, and nobody else sees it.');
    await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused();
  });

  test(`D ${how}, Keep editing keeps the time`, async ({ page }) => {
    await ask(page);
    await question(page).getByRole('button', { name: 'Keep editing' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(time(page)).toHaveValue('07:45');
    // The sheet kept its place in the history: the next Back asks again and never leaves the page.
    await page.goBack();
    await expect(question(page)).toBeVisible();
  });

  test(`D ${how}, Discard changes nothing`, async ({ page }) => {
    const was = await ask(page);
    await question(page).getByRole('button', { name: 'Discard' }).click();
    await noDialog(page);
    expect(await first(page)).toBe(was);
    await expect(line(page)).toContainText('8:00 AM');
  });
}

test('D Back closes the sheet', async ({ page }) => {
  await open(page, 'd');
  const url = page.url();
  await pressLine(page);
  await page.goBack();
  await noDialog(page);
  expect(page.url()).toBe(url);
  await expect(line(page)).toBeVisible();
});

test('a reload keeps the typed time and offers it again', async ({ page }) => {
  await open(page, 'd-kept');
  await pressLine(page);
  await time(page).fill('07:30');
  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await settled(page);
  const found = page.getByRole('dialog', { name: 'Pick up your unsaved changes?' });
  await expect(found).toContainText('1 change to the prep start');
  await found.getByRole('button', { name: 'Continue' }).click();
  await expect(time(page)).toHaveValue('07:30');
});

test('a clash and an unconfirmed save keep the typed time', async ({ page }) => {
  await open(page, 'd-clash');
  await pressLine(page);
  await time(page).fill('07:30');
  await saveButton(page).click();
  await expect(sheet(page).getByRole('alert')).toContainText('Paolo Reyes saved 7:45 AM while this was open.');
  await expect(time(page)).toHaveValue('07:30');
  await expect(saveButton(page)).toBeDisabled();
  await sheet(page).getByRole('button', { name: 'Keep mine' }).click();
  await saveButton(page).click();
  await expect(line(page)).toContainText('7:30 AM');

  await open(page, 'd-unsure');
  await pressLine(page);
  await time(page).fill('07:30');
  await saveButton(page).click();
  await expect(sheet(page).getByRole('alert')).toHaveText('The prep start may have been saved. Try again to check.');
  await expect(time(page)).toHaveValue('07:30');
  await sheet(page).getByRole('button', { name: 'Try again' }).click();
  await expect(line(page)).toContainText('7:30 AM');
});

test('the Table shows one line: above the column header under 900, in the bottom bar from 900', async ({ page }) => {
  for (const width of [390, 820] as const) {
    await open(page, 'd-table', width);
    await expect(line(page)).toHaveCount(1);
    const box = (await line(page).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual((await page.locator('.v3-bk-grid thead').boundingBox())!.y);
    const wrap = page.locator('.v3-bk-wrap');
    await wrap.evaluate((el) => el.scrollTo(0, 600));
    await expect(line(page)).not.toBeInViewport();
  }
  await open(page, 'd-table', 1440);
  await expect(line(page)).toHaveCount(1);
  await expect(page.locator('.v3-bk-foot .v3-prep')).toBeInViewport();
});

for (const largest of [false, true]) {
  test(`the Add row menu leaves the prep line readable and pressable${largest ? ' at the largest text' : ''}`, async ({ page }) => {
    await open(page, 'd-sections-table', 1440, { largest });
    await page.getByRole('button', { name: 'Add row' }).click();
    const menu = page.getByRole('menu', { name: 'Add row' });
    await expect(menu).toBeVisible();
    const box = (await line(page).boundingBox())!;
    const over = (await menu.boundingBox())!;
    expect(over.y + over.height).toBeLessThanOrEqual(box.y);
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.v3-prep') !== null, middle)).toBe(true);
    await page.mouse.click(middle.x, middle.y);
    await expect(sheet(page)).toBeVisible();
  });
}

test('nothing is wider than its screen or cut off, at every text size', async ({ page }) => {
  for (const largest of [false, true]) {
    for (const width of [390, 820, 1440] as const) {
      for (const scene of ['d', 'd-midnight', 'd-sheet', 'd-table']) {
        await open(page, scene, width, { largest });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${scene} at ${width}`).toBeLessThanOrEqual(0);
        const cut = await line(page).evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(cut, `${scene} line at ${width}`).toBeLessThanOrEqual(1);
      }
    }
  }
});

const BOTH: Look[] = ['green', 'classic'];
/** The stamped scenes, by the names of their pictures. d-long and d-long-changed came with the build. */
const SCENES: Array<{ name: string; scene?: string; largest?: boolean; sheet?: boolean; end?: boolean; looks?: Look[] }> = [
  { name: 'd', looks: ['green'] },
  { name: 'd-classic', scene: 'd', looks: ['classic'] },
  { name: 'd-after', sheet: true },
  { name: 'd-earlier', sheet: true },
  { name: 'd-fail', sheet: true },
  { name: 'd-global' },
  { name: 'd-global-sheet', sheet: true },
  { name: 'd-largest', scene: 'd', largest: true },
  { name: 'd-leaving', sheet: true },
  { name: 'd-live', sheet: true },
  { name: 'd-live-read' },
  { name: 'd-long', sheet: true },
  { name: 'd-long-changed', sheet: true },
  { name: 'd-midnight' },
  { name: 'd-midnight-sheet', sheet: true },
  { name: 'd-offline' },
  { name: 'd-saving', sheet: true },
  { name: 'd-sheet', sheet: true },
  { name: 'd-table' },
  { name: 'd-table-foot', scene: 'd-table', end: true },
  { name: 'd-table-largest', scene: 'd-table', largest: true },
  { name: 'd-template' },
  { name: 'd-theirs', sheet: true },
  { name: 'd-viewer' },
  { name: 'd-zero', sheet: true },
];

test('save every d scene at 390, 820 and 1440 in both looks', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Screenshots are captured once in Chromium');
  test.setTimeout(900_000);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  for (const width of [390, 820, 1440] as const) {
    for (const { name, scene = name, largest, sheet: withSheet, end, looks = BOTH } of SCENES) {
      for (const look of looks) {
        await open(page, scene, width, { look, largest });
        if (withSheet) await expect(page.getByRole('dialog').last()).toBeVisible();
        if (end) await page.locator('.v3-bk-wrap').evaluate((el) => el.scrollTo(0, el.scrollHeight));
        // The scene's own opening steps have run, and a picture in the wrong look fails here.
        await page.waitForTimeout(350);
        await expect(page.locator('.v3').first()).toHaveCSS('background-color', GROUND[look]);
        const file = look === 'classic' && looks.length > 1 ? `${name}-classic-${width}` : `${name}-${width}`;
        await page.screenshot({ path: path.join(SHOTS_DIR, `${file}.png`), animations: 'disabled' });
      }
    }
  }
});
