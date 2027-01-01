import { type Locator, expect, test, type Page } from 'playwright/test';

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

/**
 * Opening a cell scrolls its row into view in steps, for about a tenth of a second (so before issue 251 too). A person
 * presses a button they can see standing still: this waits for that, ten frames in the same place, and for no set time.
 */
const standsStill = (button: Locator) =>
  button.evaluate(
    (el) =>
      new Promise<void>((done) => {
        let at = '';
        let same = 0;
        const look = () => {
          const { x, y } = el.getBoundingClientRect();
          same = at === x + ',' + y ? same + 1 : 0;
          at = x + ',' + y;
          if (same >= 10) done();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );

for (const [width, touch] of [[340, true], [390, true], [600, false], [820, true], [899, false], [900, false], [1180, true], [1440, false]] as const) {
  test(`Table for editors: the small button opens the details and no row grows, ${width}${touch ? ' touch' : ''}`, async ({ browser }) => {
    const phone = width < 600;
    const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: touch });
    const page = await context.newPage();
    await page.goto('/dev/v3/S251-edit', { waitUntil: 'networkidle' });
    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: /Table/ }).click();
    const button = name(page, '.v3-bk-grid');
    await button.scrollIntoViewIfNeeded();

    // Every song line: the button is clear of the name's words and the key, and inside its cell.
    const lines = await page.locator('.v3-bk-song-row-i').evaluateAll((rows) =>
      rows.map((row) => {
        const box = (el: Element) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, r: r.right, b: r.bottom };
        };
        const words = document.createRange();
        words.selectNodeContents(row.querySelector('.v3-bk-song-t')!);
        const info = row.querySelector('.v3-bk-song-i')!;
        const i = box(info.querySelector('svg')!);
        const others = [...Array.from(words.getClientRects()).map((r) => ({ x: r.x, y: r.y, r: r.right, b: r.bottom })), ...Array.from(row.querySelectorAll('.v3-sk-pill')).map(box)];
        const cell = box(row.closest('th')!);
        const whole = box(info);
        return {
          clear: others.every((o) => i.x >= o.r || i.r <= o.x || i.y >= o.b || i.b <= o.y),
          inside: whole.x >= cell.x && whole.r <= cell.r + 1 && whole.b <= cell.b + 1,
          // On a phone the pressable box is the button's ::before, wider than the room the button takes on the line.
          w: Math.max(whole.r - whole.x, parseFloat(getComputedStyle(info, '::before').width) || 0),
          h: whole.b - whole.y,
          // The left end of the 44px answers as the button too.
          left: (() => {
            row.scrollIntoView({ block: 'center' });
            const at = info.getBoundingClientRect();
            const hit = document.elementFromPoint(at.right - 42, at.y + at.height / 2);
            return info.contains(hit);
          })(),
        };
      }),
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).toMatchObject({ clear: true, inside: true });
      if (phone) {
        expect(line.w).toBeGreaterThanOrEqual(44);
        expect(line.h).toBeGreaterThanOrEqual(44);
        expect(line.left).toBe(true);
      } else if (touch) {
        expect(line.w).toBeGreaterThanOrEqual(24);
        expect(line.h).toBeGreaterThanOrEqual(44);
      }
    }

    // As it was before: no button and the song line's own spacing. No row is taller with the button.
    const heights = () => page.locator('.v3-bk-grid tbody tr').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
    const withButton = await heights();
    const plain = await page.addStyleTag({ content: '.v3 .v3-bk-grid button.v3-bk-song-i{display:none!important}.v3 .v3-bk-song-row-i{padding-right:var(--s3)!important;column-gap:var(--s2)!important}' });
    expect(withButton).toEqual(await heights());
    await plain.evaluate((el) => (el as Element).remove());

    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(sheet(page).getByText('You are steadfast, You remain')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    await expect(button).toBeFocused();
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeHidden();
    // With a cell open for typing the details open and stay: its history step goes first.
    const title = page.locator('.v3-bk-grid th:has(.v3-bk-song-i)').first().locator('input, textarea').first();
    // A closed title lets the pointer through to its cell, which opens it.
    await title.dblclick({ force: true });
    await expect(title).toBeEditable();
    await standsStill(button);
    await button.click();
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('.v3-bk-grid')).toBeVisible();
    // Again and again: the step of the details just closed may still be on its way.
    for (let i = 0; i < 5; i += 1) {
      await title.dblclick({ force: true });
      // Every other time the cell is closed first, its own step just asked for.
      await standsStill(button);
      if (i % 2) await page.keyboard.press('Escape');
      await button.click();
      await expect(sheet(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toBeHidden();
    }
    // The name still changes the song.
    await page.locator('.v3-bk-grid').getByRole('button', { name: 'Change or remove song ' + SONG }).click();
    await expect(page.locator('.v3-bk-song-pop')).toBeVisible();
    await context.close();
  });
}
