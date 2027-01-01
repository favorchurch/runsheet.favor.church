import { expect, test, type Page } from 'playwright/test';

/** Issue 251: a song's name opens its details, for a volunteer and in Edit activity. Routes S251-viewer and S251-edit. */
const SONG = 'Glass River Hymn Through The Long Quiet Evening Service';
const name = (page: Page, root = 'body') => page.locator(root).getByRole('button', { name: 'Song details ' + SONG });
const sheet = (page: Page) => page.getByRole('dialog', { name: SONG });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const width of [360, 390, 1440]) {
  test(`volunteer, Cards and Table, ${width}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, hasTouch: width < 600 });
    const page = await context.newPage();
    await page.goto('/dev/v3/S251-viewer', { waitUntil: 'networkidle' });
    expect((await name(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    // By keyboard here: Safari gives a clicked button no focus, so there is none to give back.
    await name(page).focus();
    await page.keyboard.press('Enter');
    await expect(sheet(page).getByRole('link', { name: 'Chord chart (D)' })).toBeVisible();
    await expect(sheet(page).getByRole('link', { name: 'Watch on YouTube' })).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect(name(page)).toBeFocused();

    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: /Table/ }).click();
    const inTable = name(page, '.v3-bk-grid');
    if (width < 600) expect((await inTable.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await inTable.click();
    await expect(sheet(page)).toBeVisible();
    await context.close();
  });

  test(`Edit activity keeps what was typed, and Back closes the details first, ${width}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, hasTouch: width < 600 });
    const page = await context.newPage();
    await page.goto('/dev/v3/S251-edit', { waitUntil: 'networkidle' });
    await page.locator('.v3-act:has(button[aria-label^="Change key Bb-B for "])').first().getByRole('button', { name: 'Edit', exact: true }).click();
    const title = page.locator('.v3-ed [data-ed-field="ACTIVITYTITLE"] input, .v3-ed [data-ed-field="ACTIVITYTITLE"] textarea').first();
    await title.fill('Typed before looking');
    const button = name(page, '.v3-ed');
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(sheet(page).getByText('You are steadfast, You remain')).toBeVisible();
    // On top of the editor: the middle of the sheet is the sheet.
    await expect
      .poll(() =>
        sheet(page).evaluate((el) => {
          const box = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        }),
      )
      .toBe(true);
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('.v3-ed')).toBeVisible();
    await expect(title).toHaveValue('Typed before looking');
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await context.close();
  });
}
