import { expect, type Page } from 'playwright/test';
import { test } from './browser';

/**
 * Issue 669, part 2: Edit and New song, over /dev/v3/S669-*. The checks "edit", "leave with changes", "new song"
 * and "failed and conflicting saves" of gold-stamp/tools/checks.mjs, and what only a browser can show: the real
 * Back, the focus ring, a small screen and a phone keyboard.
 */
const PHONE = { width: 390, height: 844 };
const SMALL = { width: 360, height: 800 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1440, height: 900 };

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => {
    // The dev server's own requests (its reload client, its error overlay), cut off when a page is left.
    if (!/Failed to load chunk .*hmr-client|__nextjs_original-stack-frames due to access control/.test(error.message)) errors.push(error.message);
  });
});
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page, scene: string, size = DESKTOP, search = '') {
  await page.setViewportSize(size);
  await page.goto(`/dev/v3/S669-${scene}${search ? '?' + search : ''}`);
  await expect(page.locator('.v3-shell')).toBeVisible();
}
const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const rows = (page: Page) => page.locator('.sg-tbl tbody tr:not(.sg-band-tr), .sg-row');
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const save = (page: Page) => page.locator('.sg-save').getByRole('button', { name: /^(Save|Saving|Try again)$/ });
const cancel = (page: Page) => page.locator('.sg-save').getByRole('button', { name: 'Cancel' });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const question = (page: Page) => page.getByRole('dialog', { name: 'Leave without saving?' });
const facts = (page: Page) => page.locator('.sg-facts');

test('edit: a song found on a phone is corrected, the list knows it, and Back keeps the filter', async ({ page }) => {
  await open(page, 'library-editor', PHONE);
  await button(page, 'Find').click();
  await page.getByRole('searchbox').fill('anchor');
  await expect(rows(page)).toHaveCount(1);
  await rows(page).first().click();
  await button(page, 'Edit').click();
  await expect(field(page, 'Title')).toHaveValue('Anchor Deep');
  expect(param(page, 'edit')).toBe('1');
  await expect(save(page)).toBeDisabled();
  await expect(page.locator('.sg-save-msg')).toHaveText('One library: this changes the song for every campus.');
  await field(page, 'Original key').selectOption('E');
  await field(page, 'BPM').fill('96');
  await save(page).click();
  await expect(facts(page)).toContainText('Original keyE');
  await expect(facts(page)).toContainText('BPM96');
  await expect(page.locator('.v3-toast')).toHaveText('Saved for every campus');
  expect(param(page, 'edit')).toBeNull();
  await page.goBack();
  await expect(page.locator('.sg-pane')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('original E · 96 BPM');
  await expect(page.locator('input[type=search]')).toHaveValue('anchor');
});

test('leave with changes: Back, a click outside, Close, Escape and Cancel ask; Keep editing keeps, Discard goes', async ({ page }) => {
  await open(page, 'library-editor', DESKTOP);
  await page.locator('.sg-t').first().click();
  await button(page, 'Edit').click();
  await field(page, 'Songwriter').fill('Someone Else');
  await page.goBack();
  await expect(question(page)).toContainText('Your changes to this song are not saved yet.');
  expect(param(page, 'edit')).toBe('1');
  await button(page, 'Keep editing').click();
  await expect(question(page)).toHaveCount(0);
  await expect(field(page, 'Songwriter')).toHaveValue('Someone Else');
  // The list and the navigation are under the window: a click on them is a click outside.
  const services = (await page.locator('.v3-rail .v3-nav').getByRole('link', { name: 'Services' }).boundingBox())!;
  await page.mouse.click(services.x + 10, services.y + 10);
  await expect(question(page)).toBeVisible();
  // Back with the question open is Keep editing.
  await page.goBack();
  await expect(question(page)).toHaveCount(0);
  await cancel(page).click();
  await expect(question(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(field(page, 'Songwriter')).toHaveValue('Someone Else');
  for (const ask of [() => page.keyboard.press('Escape'), () => button(page, 'Close').click()]) {
    await ask();
    await expect(question(page)).toBeVisible();
    await button(page, 'Keep editing').click();
    await expect(question(page)).toHaveCount(0);
    await expect(field(page, 'Songwriter')).toHaveValue('Someone Else');
    expect(param(page, 'edit')).toBe('1');
  }
  await button(page, 'Close').click();
  await button(page, 'Discard').click();
  await expect(facts(page)).toBeVisible();
  await expect(button(page, 'Edit')).toBeFocused();
  // The form left no step behind: Back is the list.
  await page.goBack();
  await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
  await expect(page.locator('.sg-t').first()).toBeFocused();
});

test('leave with changes: Back in the same moment as the first change asks too', async ({ page }) => {
  await open(page, 'song-editor', PHONE);
  await button(page, 'Edit').click();
  await expect(field(page, 'Songwriter')).toBeVisible();
  await page.evaluate(() => {
    const input = [...document.querySelectorAll('label')].find((label) => label.textContent === 'Songwriter')!.control as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Someone Else');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    history.back();
  });
  await expect(question(page)).toBeVisible();
  await expect(field(page, 'Songwriter')).toHaveValue('Someone Else');
});

test('leave with changes: Save there saves and goes on; off for a wrong value; a failed one shows why', async ({ page }) => {
  await open(page, 'library-editor', PHONE);
  await page.locator('.sg-t, .sg-row').first().click();
  await button(page, 'Edit').click();
  await field(page, 'BPM').fill('7200');
  await page.goBack();
  await expect(question(page).getByRole('button', { name: 'Save' })).toBeDisabled();
  await button(page, 'Keep editing').click();
  await field(page, 'BPM').fill('90');
  await page.goBack();
  await question(page).getByRole('button', { name: 'Save' }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(facts(page)).toContainText('BPM90');
  expect(param(page, 'edit')).toBeNull();

  for (const [scene, size] of [['edit-not-saved', PHONE], ['edit-conflict', PHONE], ['edit-conflict', DESKTOP]] as const) {
    await open(page, scene, size);
    await field(page, 'BPM').fill('90');
    await cancel(page).click();
    await question(page).getByRole('button', { name: 'Save' }).click();
    await expect(question(page)).toHaveCount(0);
    // Under the lyrics: it has to come into sight, and stay there.
    await page.waitForTimeout(600);
    await expect(page.locator('.sg-outcome .v3-note')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('textbox', { name: 'BPM', exact: true })).toHaveValue('90');
    if (scene === 'edit-conflict') await expect(page.getByRole('radio', { name: 'Someone else, 2 min ago' })).toBeInViewport();
  }
});

test('leave with changes: closing the page is asked about by the browser, and only then', async ({ page }) => {
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  await open(page, 'edit', DESKTOP);
  await field(page, 'Songwriter').click();
  await page.reload();
  expect(asked).toEqual([]);
  await field(page, 'Songwriter').pressSequentially('x');
  await page.reload();
  expect(asked).toEqual(['beforeunload']);
});

test('new song: a known title is pointed out, a wrong BPM is caught, a pasted song splits, and it opens', async ({ page }) => {
  await open(page, 'library-editor', PHONE);
  await button(page, 'New song').click();
  expect(param(page, 'new')).toBe('1');
  await expect(field(page, 'Title')).toBeFocused();
  await expect(save(page)).toBeDisabled();
  await field(page, 'Title').fill('Unfailing');
  await expect(page.locator('.v3-note-warn')).toContainText('Already in the library: Unfailing');
  await field(page, 'Title').fill('Brand New Song');
  await expect(page.locator('.v3-note-warn')).toHaveCount(0);
  await field(page, 'BPM').fill('abc');
  await save(page).click();
  await expect(page.locator('.v3-err')).toHaveText('A number from 30 to 300.');
  await expect(field(page, 'BPM')).toBeFocused();
  await field(page, 'BPM').fill('100');
  await field(page, 'Themes').fill('Mornings');
  await page.keyboard.press('Enter');
  await field(page, 'Words of Verse 1').focus();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text', 'Verse 1\nLine a\nLine b\n\nChorus\nLine c\n\nBridge\nLine d');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.sg-lyr')).toHaveCount(3);
  await save(page).click();
  await expect(page.locator('.sg-bar h1')).toHaveText('Brand New Song');
  await expect(page.locator('.v3-toast')).toHaveText('Song added for every campus');
  await expect(page.locator('.sg-body')).toContainText('Line c');
  await expect(page.locator('.sg-themes')).toContainText('Mornings');
  await page.goBack();
  await expect(rows(page)).toHaveCount(36);
});

test('failed and conflicting saves: what was typed is kept, and each detail that differs is a choice', async ({ page }) => {
  await open(page, 'edit-not-saved', PHONE);
  await field(page, 'BPM').fill('90');
  await save(page).click();
  await expect(page.locator('.v3-note-bad')).toHaveText('Not saved. Check your connection and try again. What you typed is kept.');
  await expect(page.locator('.v3-note-bad')).toBeInViewport();
  await expect(field(page, 'BPM')).toHaveValue('90');
  await expect(save(page)).toHaveText('Try again');
  await save(page).click();
  await expect(facts(page)).toContainText('BPM90');

  await open(page, 'edit-conflict', PHONE);
  await field(page, 'Original key').selectOption('E');
  await field(page, 'BPM').fill('90');
  await field(page, 'CCLI').fill('12345');
  await save(page).click();
  await expect(page.locator('.sg-outcome')).toContainText('Someone else changed this song while you were editing. Choose the original key and the BPM to keep.');
  await expect(page.getByRole('radio')).toHaveCount(4);
  const key = page.getByRole('radiogroup', { name: 'Original key' });
  await key.getByRole('radio', { name: 'Someone else' }).click();
  await expect(key.getByRole('radio', { name: 'Someone else' })).toBeChecked();
  await save(page).click();
  await expect(facts(page)).toContainText('Original keyA');
  await expect(facts(page)).toContainText('BPM90');
  await expect(facts(page)).toContainText('CCLI12345');
});

test('an address with a form opens it; a reader and an archived song get the song', async ({ page }) => {
  await open(page, 'library-editor', DESKTOP, 'key=D&song=1002&edit=1');
  await expect(field(page, 'Title')).toHaveValue('Anchor Deep');
  await cancel(page).click();
  await expect(facts(page)).toBeVisible();
  expect(param(page, 'key')).toBe('D');
  await open(page, 'library-reader', PHONE, 'song=1002&edit=1');
  await expect(facts(page)).toBeVisible();
  await expect(page.locator('.sg-form')).toHaveCount(0);
  await open(page, 'library-reader', PHONE, 'new=1');
  await expect(rows(page)).toHaveCount(35);
  await open(page, 'library', DESKTOP, 'song=1004&edit=1');
  await expect(page.locator('.sg-pane .v3-note')).toContainText('Archived.');
  await expect(button(page, 'Edit')).toHaveCount(0);
});

test('without a connection New song, Edit and Save are off and say why', async ({ page }) => {
  await open(page, 'song-offline', PHONE);
  await expect(button(page, 'Edit')).toBeDisabled();
  await expect(page.locator('.sg-reason')).toHaveText('Songs need a connection.');
  await open(page, 'library-offline', PHONE);
  await expect(button(page, 'New song')).toBeDisabled();
  await expect(button(page, 'New song')).toHaveAccessibleDescription('Songs need a connection.');
  await open(page, 'edit-offline', DESKTOP);
  await field(page, 'Songwriter').fill('Someone Else');
  await expect(save(page)).toBeDisabled();
  await expect(page.locator('.sg-save-msg')).toHaveText('Songs need a connection.');
});

test('works by keyboard: focus goes into the form, shows the ring, and comes back to Edit', async ({ page, browserName }) => {
  await open(page, 'song-editor', DESKTOP);
  await button(page, 'Edit').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('form', { name: 'Edit song' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(field(page, 'Title')).toBeFocused();
  await expect(field(page, 'Title')).toHaveCSS('outline-style', 'solid');
  const more = button(page, 'More for Chorus');
  await more.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(field(page, 'Name of section 1')).toHaveValue('Chorus');
  await expect(more).toBeFocused();
  await expect(more).toHaveCSS('outline-style', 'solid');
  // Safari's Tab skips buttons unless its user asks for them.
  if (browserName === 'chromium') {
    await field(page, 'Words of Bridge').focus();
    for (const name of ['Add a section', 'Cancel', 'Save']) {
      await page.keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveText(name);
    }
  } else await save(page).focus();
  await page.keyboard.press('Enter');
  await expect(facts(page)).toBeVisible();
  await expect(button(page, 'Edit')).toBeFocused();
});

test('nothing scrolls sideways at 360, 390, 820 or 1440, and no field makes iOS zoom', async ({ page }) => {
  for (const size of [SMALL, PHONE, TABLET, DESKTOP]) {
    for (const scene of ['edit', 'new', 'edit-check', 'edit-offline', 'song-editor', 'library-offline']) {
      await open(page, scene, size);
      await expect(page.locator(scene === 'library-offline' ? '.sg-new' : scene === 'song-editor' ? '.sg-facts' : '.sg-save')).toBeVisible();
      expect(await sideways(page), `${scene} at ${size.width}`).toBeLessThanOrEqual(0);
      if (scene !== 'edit-check') continue;
      const sizes = await page.locator('.sg-form :is(input, select, textarea)').evaluateAll((all) => all.map((el) => parseFloat(getComputedStyle(el).fontSize)));
      expect(sizes.length).toBeGreaterThan(8);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
    }
    await open(page, 'edit-conflict', size);
    await field(page, 'Original key').selectOption('E');
    await save(page).click();
    await expect(page.locator('.sg-conf-o')).toBeVisible();
    expect(await sideways(page), `a choice at ${size.width}`).toBeLessThanOrEqual(0);
  }
});

test('in the window the head and the save bar stay in sight, and every field is clear of them', async ({ page }) => {
  for (const size of [{ width: 900, height: 700 }, DESKTOP]) {
    await open(page, 'edit', size);
    const fields = page.locator('.sg-form :is(input, select, textarea)');
    await expect(fields.first()).toBeVisible();
    for (let i = 0; i < (await fields.count()); i += 1) {
      await fields.nth(i).focus();
      // Long lyrics are taller than the room: their first line is what has to be clear.
      const hidden = await fields.nth(i).evaluate((node) => {
        const r = node.getBoundingClientRect();
        return r.height < 100 && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== node ? node.getAttribute('aria-label') ?? node.id : null;
      });
      expect(hidden).toBeNull();
      await expect(page.locator('.sg-bar')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.sg-save')).toBeInViewport({ ratio: 1 });
    }
  }
});

test('a resize past 900 keeps what was typed', async ({ page }) => {
  await open(page, 'edit', DESKTOP);
  await field(page, 'Songwriter').fill('Someone Else');
  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    await expect(page.locator(size === PHONE ? '.v3-svc-top' : '[role=dialog]')).toBeVisible();
    await expect(field(page, 'Songwriter')).toHaveValue('Someone Else');
    await expect(field(page, 'Songwriter')).toBeFocused();
  }
});

test('above a phone keyboard every field that takes the focus is in sight', async ({ page }) => {
  await open(page, 'edit', { width: 390, height: 430 });
  const fields = page.locator('.sg-form :is(input, select, textarea)');
  await expect(fields.first()).toBeVisible();
  for (let i = 0; i < (await fields.count()); i += 1) {
    const hidden = await fields.nth(i).evaluate((node: HTMLElement) => {
      node.focus();
      const box = node.getBoundingClientRect();
      const at = document.elementFromPoint(box.left + box.width / 2, box.top + 22);
      return at === node ? null : `${node.getAttribute('aria-label') ?? node.id} under ${at?.className}`;
    });
    expect(hidden).toBeNull();
  }
  await field(page, 'Songwriter').fill('Someone Else');
  await save(page).click();
  await expect(facts(page)).toBeVisible();
});
