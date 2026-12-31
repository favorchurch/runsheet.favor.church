const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const port = process.argv[2];
if (!port) throw new Error('usage: node tests/song-key-251/capture-edit.cjs <port>');

const outDir = path.resolve('docs/v3/251-song-key-build/edit');
const artifacts = path.resolve('OFFICE_ARTIFACTS');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(artifacts, { recursive: true });

const save = async (page, name) => {
  await page.screenshot({ path: path.join(outDir, name), fullPage: false });
  await page.screenshot({ path: path.join(artifacts, name), fullPage: false });
};

(async () => {
  const browser = await chromium.launch();
  for (const width of [390, 1440]) {
    const height = width < 600 ? 844 : 900;
    const page = await browser.newPage({ viewport: { width, height } });

    // Before: S251-read (Cards) and S251-table (Table)
    await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-read`, { waitUntil: 'networkidle', timeout: 240_000 });
    await page.waitForTimeout(400);
    await save(page, `before-cards-${width}.png`);

    await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-table`, { waitUntil: 'networkidle', timeout: 240_000 });
    await page.waitForTimeout(400);
    await save(page, `before-table-${width}.png`);

    // After: S251-edit (Cards with key controls open/expanded) and Table view
    await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-edit`, { waitUntil: 'networkidle', timeout: 240_000 });
    await page.waitForSelector('.v3-sk-btn', { timeout: 30_000 });
    await page.waitForTimeout(400);
    await save(page, `after-cards-${width}.png`);

    // Open key list on 390 to verify visual layout and 44px rows
    if (width === 390) {
      await page.getByRole('button', { name: /Change key Bb-B/ }).first().click();
      await page.waitForSelector('[data-song-key-dialog]', { timeout: 10_000 });
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(artifacts, 'after-keylist-390.png'), fullPage: false });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }

    await page.getByRole('button', { name: 'Table' }).click();
    await page.waitForSelector('.v3-bk-grid', { timeout: 30_000 });
    await page.waitForTimeout(400);
    await save(page, `after-table-${width}.png`);

    await page.close();
  }
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
