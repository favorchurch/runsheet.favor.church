const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const mode = process.argv[2]; // 'after' | 'before'
const port = process.argv[3];
if (!mode || !port || !['after', 'before'].includes(mode)) {
  throw new Error('usage: node tests/song-key-251/capture-edit.cjs <after|before> <port>');
}

const outDir = path.resolve('docs/v3/251-song-key-build/edit');
const artifacts = path.resolve('OFFICE_ARTIFACTS');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(artifacts, { recursive: true });

const save = async (page, name) => {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(outDir, name), fullPage: false });
  await page.screenshot({ path: path.join(artifacts, name), fullPage: false });
};

(async () => {
  const browser = await chromium.launch();
  for (const width of [390, 1440]) {
    const height = width < 600 ? 844 : 900;
    const page = await browser.newPage({ viewport: { width, height } });

    if (mode === 'before') {
      // Base 9f3a3416: open the SAME activity (ACT.fastSongs: "A Long Made Up Song Title For The Service (Bb-B-C-D)").
      await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-read`, { waitUntil: 'networkidle', timeout: 240_000 });
      const row = page.getByRole('button', { name: /A Long Made Up Song Title For The Service/ }).first();
      await row.scrollIntoViewIfNeeded();
      await row.click();
      await page.waitForTimeout(400);
      await save(page, `before-cards-${width}.png`);

      await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-table`, { waitUntil: 'networkidle', timeout: 240_000 });
      await page.waitForSelector('.v3-bk-grid', { timeout: 30_000 });
      await page.waitForTimeout(400);
      await save(page, `before-table-${width}.png`);
    } else {
      // After: S251-edit Cards opened (same activity expanded), key list open with 4 keys, offer after set, and Table line.
      await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-edit`, { waitUntil: 'networkidle', timeout: 240_000 });
      await page.waitForSelector('.v3-sk-btn', { timeout: 30_000 });
      const fastRow = page.locator('.v3-act:has(.v3-sk-wrap)').first();
      await fastRow.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await save(page, `after-cards-${width}.png`);

      // Key list open with several keys (Bb-B-C-D)
      await page.getByRole('button', { name: /^Change key Bb-B-C-D for / }).first().click();
      await page.waitForSelector('[data-song-key-dialog]', { timeout: 10_000 });
      await page.waitForTimeout(250);
      await save(page, `after-keylist-${width}.png`);

      // Close the 4-key dialog, then change the key on Evening Worship Set (Bb-B -> E-B) so "Also set for 4PM, now G" appears on the line.
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      await page.getByRole('button', { name: /^Change key Bb-B for / }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Key for this service' });
      await dialog.getByRole('button', { name: 'E', exact: true }).click();
      await page.waitForSelector('.v3-sk-offer', { timeout: 10_000 });
      const slowRow = page.locator('.v3-act:has(.v3-sk-offer)').first();
      await slowRow.scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      await save(page, `after-offer-${width}.png`);

      // Reload fresh for clean Table view showing Bb-B-C-D single line button.
      await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-edit`, { waitUntil: 'networkidle', timeout: 240_000 });
      await page.waitForSelector('.v3-sk-btn', { timeout: 30_000 });
      await page.getByRole('button', { name: 'Table' }).click();
      await page.waitForSelector('.v3-bk-grid', { timeout: 30_000 });
      await page.waitForTimeout(400);
      await save(page, `after-table-${width}.png`);
    }

    await page.close();
  }
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
