import { expect, test } from 'playwright/test';

const WIDTHS = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1440, height: 900 },
] as const;

async function assertNoHorizontalOverflow(page: import('playwright/test').Page, label: string) {
  const dims = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    body: document.body.scrollWidth,
    doc: document.documentElement.scrollWidth,
  }));
  expect(dims.body, `${label}: body scrollWidth ${dims.body} > viewport ${dims.viewport}`).toBeLessThanOrEqual(dims.viewport);
  expect(dims.doc, `${label}: documentElement scrollWidth ${dims.doc} > viewport ${dims.viewport}`).toBeLessThanOrEqual(dims.viewport);
}

test.describe('S251-edit song key controls', () => {
  test('44px key targets on phones, no sideways scroll at 360/390/820/1440, keyboard flow', async ({ page, browserName }) => {
    for (const vp of WIDTHS) {
      await page.setViewportSize(vp);
      await page.goto('/dev/v3/S251-edit', { waitUntil: 'networkidle' });
      await page.waitForSelector('.v3-sk-btn', { timeout: 30_000 });
      await assertNoHorizontalOverflow(page, `${browserName} Cards ${vp.width}`);

      const trigger = page.getByRole('button', { name: /^Change key Bb-B for / }).first();
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: 'Key for this service' });
      await expect(dialog).toBeVisible();
      await assertNoHorizontalOverflow(page, `${browserName} Cards+KeyList ${vp.width}`);

      if (vp.width < 600) {
        const heights = await dialog.locator('.v3-sk-opt, .v3-sk-act, .v3-sk-close').evaluateAll((els) =>
          els.map((el) => ({ text: el.textContent?.trim() || el.getAttribute('aria-label'), height: el.getBoundingClientRect().height })),
        );
        expect(heights.length).toBeGreaterThanOrEqual(30);
        for (const item of heights) {
          expect(item.height, `${browserName} ${vp.width} control ${item.text} height`).toBeGreaterThanOrEqual(44);
        }
      }

      // Keyboard Escape returns focus to the trigger.
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      // Table view overflow check + Table phone key dialog check.
      await page.getByRole('button', { name: 'Table' }).click();
      await page.waitForSelector('.v3-bk-grid', { timeout: 30_000 });
      await assertNoHorizontalOverflow(page, `${browserName} Table ${vp.width}`);

      if (vp.width < 600) {
        const tableTrigger = page.getByRole('button', { name: /^Change key Bb-B for / }).first();
        await tableTrigger.click();
        const tableDialog = page.getByRole('dialog', { name: 'Key for this service' });
        await expect(tableDialog).toBeVisible();
        const tableHeights = await tableDialog.locator('.v3-sk-opt').evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect().height),
        );
        expect(tableHeights).toHaveLength(28);
        for (const h of tableHeights) expect(h).toBeGreaterThanOrEqual(44);
        await assertNoHorizontalOverflow(page, `${browserName} Table+KeyList ${vp.width}`);
        await page.keyboard.press('Escape');
      }
    }

    // Keyboard pick & "Also set for 4PM" flow in Cards at 1440 (K2: no offer before setting a key).
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/dev/v3/S251-edit', { waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: 'Also set for 4PM' })).toHaveCount(0);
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
    const offer = page.getByRole('button', { name: 'Also set for 4PM' }).first();
    await expect(offer).toBeVisible();
    await offer.click();
    await expect(page.getByText('Set for 4PM').first()).toBeVisible();
  });
});
