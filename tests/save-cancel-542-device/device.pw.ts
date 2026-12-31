import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 542 on a real device copy: what survives a reload and a sign-out, who sees it, what two tabs do, and that
 * nothing is sent without the press. The fixture records its writes (window.__writes) and sends no request.
 */

const HERE = '/dev/v3/S542-device';
const FOUND = 'Pick up your unsaved changes?';
const TITLE = 'MC2 and offering';

const writes = (page: Page) => page.evaluate(() => (window as unknown as { __writes?: string[] }).__writes ?? []);
const editor = (page: Page) => page.locator('.v3-ed');
const title = (page: Page) => editor(page).getByRole('textbox', { name: 'Title' });
const save = (page: Page) => editor(page).getByRole('button', { name: 'Save', exact: true });
const found = (page: Page) => page.getByRole('dialog', { name: FOUND });
const row = (page: Page, name: string) => page.locator('.v3-ws-list > li.v3-ws-item').filter({ hasText: name }).first();

async function open(page: Page, person = 7) {
  await page.goto(`${HERE}?person=${person}`);
  await expect(row(page, 'MC2')).toBeVisible();
  // The dev server's own badge floats over the page and would cover a control.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
}

async function typeDraft(page: Page) {
  await row(page, 'MC2').locator('.v3-act-h').click();
  await row(page, 'MC2').getByRole('button', { name: 'Edit', exact: true }).click();
  await title(page).fill(TITLE);
  await expect(editor(page).getByText(/Not saved yet\.|Offline\. Kept on this device\./)).toBeVisible();
  await expect.poll(() => kept(page)).toBe(1);
}

/** How many drafts the device holds. */
const kept = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open('runsheet-v3-drafts');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          if (!db.objectStoreNames.contains('drafts')) {
            db.close();
            return resolve(0);
          }
          const count = db.transaction('drafts').objectStore('drafts').count();
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
        };
      }),
  );

let errors: string[] = [];

test.beforeEach(({ context }) => {
  errors = [];
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

/** A reload or a closed tab warns while something is unsaved: the person goes on. */
const goOn = (page: Page) => page.on('dialog', (dialog) => void dialog.accept());

test('after a reload the same person is offered the draft, and another person on the device is not', async ({ page }) => {
  goOn(page);
  await open(page);
  await typeDraft(page);
  await page.reload();
  await expect(found(page)).toContainText('1 change to MC2 from');

  await open(page, 8);
  await row(page, 'MC2').locator('.v3-act-h').click();
  await row(page, 'MC2').getByRole('button', { name: 'Edit', exact: true }).click();
  // Takes typing only once the device has been read, so a draft offered to them would be on screen by now.
  await expect(page.locator('.v3-ed-b:not([inert])')).toBeVisible();
  await expect(found(page)).toHaveCount(0);
  await expect(title(page)).toHaveValue('MC2');

  await open(page);
  await found(page).getByRole('button', { name: 'Continue' }).click();
  await expect(title(page)).toHaveValue(TITLE);
  expect(await writes(page)).toEqual([]);
});

test('a sign-out the app starts by itself after a version change keeps the draft', async ({ page, context, baseURL }) => {
  goOn(page);
  await open(page);
  await typeDraft(page);

  // The browser holds an older major version: the next page load is turned into a sign-out by the app.
  // Cleared first: WebKit keeps the value it holds when one is added over it.
  await context.clearCookies({ name: 'favor-connect-major-version' });
  await context.addCookies([{ name: 'favor-connect-major-version', value: '1', domain: new URL(baseURL!).hostname, path: '/' }]);
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  // The sign-in page would start a sign-in by itself and leave while it is still loading, which WebKit reports as a
  // page error of the dev server's own script. Marked as after a sign-out, it waits: the sign-out is what is checked.
  await context.addCookies([{ name: 'runsheet_signed_out', value: '1', domain: new URL(baseURL!).hostname, path: '/' }]);
  await page.reload();
  expect(asked.some((url) => url.includes('/api/auth/logout?clearAllCookies=1'))).toBe(true);
  await page.waitForURL(/\/signin/);
  await page.waitForLoadState('networkidle');

  await open(page);
  await expect(found(page)).toContainText('1 change to MC2 from');
});

test('sign out with Discard removes the draft', async ({ page }) => {
  goOn(page);
  await open(page);
  await typeDraft(page);
  // The editor's column is closed by its own question first, so the draft is left without it.
  await page.reload();
  await found(page).getByRole('button', { name: 'Continue' }).click();
  await expect(title(page)).toHaveValue(TITLE);

  await page.locator('.v3-rail').getByRole('button', { name: /^Account:/ }).click();
  await page.getByRole('link', { name: 'Sign out' }).click();
  await page.getByRole('dialog', { name: /^Save changes/ }).getByRole('button', { name: 'Discard' }).click();
  // The person's own sign-out ends on the sign-in page, which waits there. It finishes loading before it is left.
  await page.waitForURL(/\/signin/);
  await page.waitForLoadState('networkidle');

  await open(page);
  await expect(row(page, 'MC2')).toBeVisible();
  expect(await kept(page)).toBe(0);
  await expect(found(page)).toHaveCount(0);
});

test('a second tab takes the draft, the first says so, and only the second saves it', async ({ context }) => {
  const first = await context.newPage();
  await open(first);
  await typeDraft(first);

  const second = await context.newPage();
  await open(second);
  await found(second).getByRole('button', { name: 'Continue' }).click();
  await expect(title(second)).toHaveValue(TITLE);

  const moved = first.getByRole('dialog', { name: 'Your unsaved changes moved to another tab' });
  await expect(moved).toBeVisible();
  await expect(editor(first)).toHaveCount(0);
  await moved.getByRole('button', { name: 'OK' }).click();
  await expect(first.getByRole('button', { name: 'Open in another tab' })).toBeVisible();

  await save(second).click();
  await expect.poll(() => writes(second)).toEqual(['saveDraft']);
  await expect(first.getByRole('button', { name: 'Open in another tab' })).toHaveCount(0);
  expect(await writes(first)).toEqual([]);
  expect(await kept(second)).toBe(0);
});

test('offline the draft goes on with Save off, and nothing is sent when the connection returns', async ({ page, context }) => {
  goOn(page);
  await open(page);
  // The editor is loaded before the connection goes.
  await row(page, 'MC2').locator('.v3-act-h').click();
  await row(page, 'MC2').getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(title(page)).toBeVisible();
  await context.setOffline(true);
  await title(page).fill(TITLE);
  await expect(editor(page).getByText('Offline. Kept on this device.')).toBeVisible();
  await expect(save(page)).toBeDisabled();

  await context.setOffline(false);
  await expect(save(page)).toBeEnabled();
  await page.waitForTimeout(1_000);
  expect(await writes(page)).toEqual([]);
});

test('a text the older version had not saved is offered once', async ({ page }) => {
  goOn(page);
  await open(page);
  // As the version before Save and Cancel kept it: MC2's title, over the stored one.
  await page.evaluate(() =>
    window.localStorage.setItem('runsheet-unsaved:7:2291', JSON.stringify([{ itemId: 9, field: 'ACTIVITYTITLE', value: 'MC2 and offering', base: 'MC2' }])),
  );
  await page.reload();
  // It has no time of its own: the dialog says when it was found.
  const said = /1 change to this runsheet was not saved\. Found on \d{1,2} \w{3,4} at \d{1,2}:\d{2}[AP]M, typed earlier\./;
  await expect(found(page)).toContainText(said);
  expect(await page.evaluate(() => window.localStorage.getItem('runsheet-unsaved:7:2291'))).toBeNull();

  await page.reload();
  await expect(found(page)).toContainText(said);
  await expect(page.getByRole('button', { name: 'Restore unsaved changes' })).toHaveCount(0);
  expect(await writes(page)).toEqual([]);
});
