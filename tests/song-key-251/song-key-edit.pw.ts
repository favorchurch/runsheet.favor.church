import { expect, test, type Page } from 'playwright/test';

const WIDTHS = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1440, height: 900 },
] as const;

type Box = { x: number; y: number; width: number; height: number };

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width - 0.5 && a.x + a.width > b.x + 0.5 && a.y < b.y + b.height - 0.5 && a.y + a.height > b.y + 0.5;
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const dims = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    body: document.body.scrollWidth,
    doc: document.documentElement.scrollWidth,
  }));
  expect(dims.body, `${label}: body scrollWidth ${dims.body} > viewport ${dims.viewport}`).toBeLessThanOrEqual(dims.viewport);
  expect(dims.doc, `${label}: documentElement scrollWidth ${dims.doc} > viewport ${dims.viewport}`).toBeLessThanOrEqual(dims.viewport);
}

async function assertDialogPhoneSizes(page: Page, label: string) {
  const dialog = page.getByRole('dialog', { name: 'Key for this service' });
  await expect(dialog).toBeVisible();
  const controls = await dialog
    .locator('.v3-sk-seq-key, .v3-sk-seq-rm, .v3-sk-opt, .v3-sk-act, .v3-sk-close')
    .evaluateAll((els) =>
      els.map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          cls: el.className,
          text: el.textContent?.trim() || el.getAttribute('aria-label') || '',
          width: rect.width,
          height: rect.height,
        };
      }),
    );
  expect(controls.length, `${label}: dialog controls count`).toBeGreaterThanOrEqual(32);
  for (const item of controls) {
    expect(item.height, `${label}: ${item.text} height ${item.height}`).toBeGreaterThanOrEqual(44);
    if (String(item.cls).includes('v3-sk-seq-rm')) {
      expect(item.width, `${label}: ${item.text} width ${item.width}`).toBeGreaterThanOrEqual(44);
    }
  }
}

test.describe('S251-edit song key controls', () => {
  test('K5: single line button, 44px phone sizes with several keys, non-overlapping touch area, 5 keys at 360, keyboard flow', async ({ page, browserName }) => {
    for (const vp of WIDTHS) {
      await page.setViewportSize(vp);
      await page.goto('/dev/v3/S251-edit', { waitUntil: 'networkidle' });
      await page.waitForSelector('.v3-sk-btn', { timeout: 30_000 });
      await assertNoHorizontalOverflow(page, `${browserName} Cards ${vp.width}`);

      // Single button on the line: no chips or inline Add another key.
      const cardLine = page.locator('.v3-ws-songs li:has(.v3-sk-wrap)').first();
      await expect(cardLine.locator('.v3-sk-wrap button')).toHaveCount(1);
      await expect(cardLine.locator('.v3-sk-extra, .v3-sk-add')).toHaveCount(0);

      const trigger = page.getByRole('button', { name: /^Change key Bb-B-C-D for / }).first();
      if (vp.width < 600) {
        const btnBox = (await trigger.boundingBox())!;
        expect(btnBox.height, `${browserName} Cards ${vp.width} line button height`).toBeGreaterThanOrEqual(44);
        const songBox = (await cardLine.locator('.v3-ws-song').boundingBox())!;
        expect(overlaps(btnBox, songBox), `${browserName} Cards ${vp.width} line button overlaps song name`).toBe(false);
        const nextRow = page.locator('.v3-act:has(.v3-sk-wrap) + .v3-act').first();
        if (await nextRow.count()) {
          const nextBox = (await nextRow.boundingBox())!;
          expect(overlaps(btnBox, nextBox), `${browserName} Cards ${vp.width} line button overlaps row below`).toBe(false);
        }
      }

      await trigger.click();
      const dialog = page.getByRole('dialog', { name: 'Key for this service' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('group', { name: 'Keys in order' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${browserName} Cards+KeyList ${vp.width}`);

      if (vp.width < 600) {
        await assertDialogPhoneSizes(page, `${browserName} Cards ${vp.width}`);
      }

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      // Table view overflow + single button + phone touch-area checks.
      await page.getByRole('button', { name: 'Table' }).click();
      await page.waitForSelector('.v3-bk-grid', { timeout: 30_000 });
      await assertNoHorizontalOverflow(page, `${browserName} Table ${vp.width}`);

      const tableSongRow = page.locator('.v3-bk-song-row').first();
      await expect(tableSongRow.locator('.v3-sk-wrap button')).toHaveCount(1);

      const tableTrigger = page.getByRole('button', { name: /^Change key Bb-B-C-D for / }).first();
      if (vp.width < 600) {
        const tBtnBox = (await tableTrigger.boundingBox())!;
        expect(tBtnBox.height, `${browserName} Table ${vp.width} line button height`).toBeGreaterThanOrEqual(44);
        const tSongBox = (await tableSongRow.locator('.v3-bk-song').boundingBox())!;
        expect(overlaps(tBtnBox, tSongBox), `${browserName} Table ${vp.width} line button overlaps song name`).toBe(false);
        const nextTr = page.locator('tbody tr[data-row]:has(.v3-sk-wrap) + tr[data-row]').first();
        if (await nextTr.count()) {
          const nextTrBox = (await nextTr.boundingBox())!;
          expect(overlaps(tBtnBox, nextTrBox), `${browserName} Table ${vp.width} line button overlaps row below`).toBe(false);
        }
        await tableTrigger.click();
        await assertDialogPhoneSizes(page, `${browserName} Table ${vp.width}`);
        await assertNoHorizontalOverflow(page, `${browserName} Table+KeyList ${vp.width}`);
        await page.keyboard.press('Escape');
      }
    }

    // Five keys at 360px: add a 5th key (E) to Bb-B-C-D, check no overflow and 44px controls in both Cards and Table.
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/dev/v3/S251-edit', { waitUntil: 'networkidle' });
    const fourKeyBtn = page.getByRole('button', { name: /^Change key Bb-B-C-D for / }).first();
    await fourKeyBtn.click();
    const fiveDialog = page.getByRole('dialog', { name: 'Key for this service' });
    await fiveDialog.getByRole('button', { name: 'Add another key' }).click();
    await page.getByRole('dialog', { name: 'Add another key' }).getByRole('button', { name: 'E', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Change key Bb-B-C-D-E for / }).first()).toBeVisible();
    await assertNoHorizontalOverflow(page, `${browserName} Cards 5-keys 360`);
    await page.getByRole('button', { name: /^Change key Bb-B-C-D-E for / }).first().click();
    await assertDialogPhoneSizes(page, `${browserName} Cards+KeyList 5-keys 360`);
    await assertNoHorizontalOverflow(page, `${browserName} Cards+KeyList 5-keys 360`);
    await page.keyboard.press('Escape');

    await page.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeHidden();
    await page.getByRole('button', { name: 'Table' }).click();
    await page.waitForSelector('.v3-bk-grid', { timeout: 30_000 });
    await assertNoHorizontalOverflow(page, `${browserName} Table 5-keys 360`);
    await page.getByRole('button', { name: /^Change key Bb-B-C-D-E for / }).first().click();
    await assertDialogPhoneSizes(page, `${browserName} Table+KeyList 5-keys 360`);
    await assertNoHorizontalOverflow(page, `${browserName} Table+KeyList 5-keys 360`);
    await page.keyboard.press('Escape');

    // F6: under 600px (360 and 390), "Also set for" and editor "Change song" buttons are >= 44px high without overlapping neighbours.
    for (const phone of [
      { width: 360, height: 780 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(phone);
      await page.goto('/dev/v3/S251-edit', { waitUntil: 'networkidle' });
      const slowKey = page.getByRole('button', { name: /^Change key Bb-B for / }).first();
      await slowKey.click();
      await page.getByRole('dialog', { name: 'Key for this service' }).getByRole('button', { name: 'E', exact: true }).click();
      const offerBtn = page.getByRole('button', { name: 'Also set for 4PM, now G' }).first();
      await expect(offerBtn).toBeVisible();
      const offerBox = (await offerBtn.boundingBox())!;
      expect(offerBox.height, `${browserName} ${phone.width} offer button height`).toBeGreaterThanOrEqual(44);
      const lineBox = (await page.getByRole('button', { name: /^Change key E-B for / }).first().boundingBox())!;
      expect(overlaps(offerBox, lineBox), `${browserName} ${phone.width} offer overlaps key button`).toBe(false);
      await assertNoHorizontalOverflow(page, `${browserName} Cards+Offer ${phone.width}`);

      await page.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeHidden();
      await page.locator('.v3-act:has(button[aria-label^="Change key E-B for "])').first().getByRole('button', { name: 'Edit' }).click();
      const changeSongBtn = page.locator('.v3-ed-songs .v3-ws-song-btn').first();
      await expect(changeSongBtn).toBeVisible();
      const songBtnBox = (await changeSongBtn.boundingBox())!;
      expect(songBtnBox.height, `${browserName} ${phone.width} Change song button height`).toBeGreaterThanOrEqual(44);
      const edKeyBox = (await page.locator('.v3-ed .v3-sk-btn').first().boundingBox())!;
      expect(overlaps(songBtnBox, edKeyBox), `${browserName} ${phone.width} Change song overlaps key button`).toBe(false);
      const edRemoveBox = (await page.locator('.v3-ed-songs button[aria-label^="Remove "]').first().boundingBox())!;
      expect(overlaps(songBtnBox, edRemoveBox), `${browserName} ${phone.width} Change song overlaps remove button`).toBe(false);
      const edPencilBox = (await page.locator('.v3-ed-songs button[aria-label^="Change song "]').first().boundingBox())!;
      expect(edPencilBox.height, `${browserName} ${phone.width} edit button height`).toBeGreaterThanOrEqual(44);
      expect(edPencilBox.width, `${browserName} ${phone.width} edit button width`).toBeGreaterThanOrEqual(44);
      for (const [what, box] of [['song name', songBtnBox], ['key button', edKeyBox], ['remove button', edRemoveBox]] as const) {
        expect(overlaps(edPencilBox, box), `${browserName} ${phone.width} edit button overlaps ${what}`).toBe(false);
      }
      await assertNoHorizontalOverflow(page, `${browserName} Editor ${phone.width}`);
    }

    // Keyboard pick & "Also set for 4PM, now G" flow in Cards at 1440 (K2: no offer before setting a key).
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/dev/v3/S251-edit', { waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: /^Also set for 4PM/ })).toHaveCount(0);
    const trigger = page.getByRole('button', { name: /^Change key Bb-B for / }).first();
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Key for this service' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Original key Ab')).toBeVisible();
    const keyE = dialog.getByRole('button', { name: 'E', exact: true });
    await keyE.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: /^Change key E-B for / }).first()).toBeVisible();
    const offer = page.getByRole('button', { name: 'Also set for 4PM, now G' }).first();
    await expect(offer).toBeVisible();
    await offer.click();
    await expect(page.getByText('Set for 4PM').first()).toBeVisible();
  });
});
