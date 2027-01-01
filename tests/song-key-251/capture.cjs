const { chromium, webkit } = require('playwright');
const fs = require('fs');
const path = require('path');
const [port, phase] = process.argv.slice(2);
if (!port || !['before', 'after'].includes(phase)) throw new Error('usage: node tests/song-key-251/capture.cjs <port> before|after');
const artifacts = path.resolve('OFFICE_ARTIFACTS');
const pictures = path.resolve('docs/v3/251-song-key-build/add-song');
fs.mkdirSync(artifacts, { recursive: true });
fs.mkdirSync(pictures, { recursive: true });
// A row with no song: the Add song line is on it after the change, and its title is selected for the picture.
const songless = (page) => page.locator('tbody tr').filter({ hasNot: page.locator('.v3-bk-song-t') }).filter({ hasNot: page.locator('.v3-prep-pencil-tbl') }).first();
(async () => {
  for (const [engine, browserType] of Object.entries({ chromium, webkit })) {
    const browser = await browserType.launch();
    for (const width of [390, 820, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : width < 900 ? 1180 : 900 } });
      await page.goto('http://127.0.0.1:' + port + '/dev/v3/S251-table', { timeout: 240000 });
      const row = songless(page);
      await row.waitFor({ timeout: 240000 });
      await page.waitForTimeout(500);
      await row.locator('th').first().click();
      await page.mouse.move(1, 1);
      await page.waitForTimeout(300);
      const rowHeights = await page.locator('tbody tr').evaluateAll((els) => els.map((el) => ({ title: (el.querySelector('textarea') || {}).value || '', songs: el.querySelectorAll('.v3-bk-song-t').length, height: el.getBoundingClientRect().height })));
      fs.writeFileSync(path.join(artifacts, 'rows-' + phase + '-' + engine + '-' + width + '.json'), JSON.stringify(rowHeights, null, 1));
      const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, body: document.body.scrollWidth, document: document.documentElement.scrollWidth }));
      console.log(phase, engine, width, JSON.stringify(dimensions));
      if (phase === 'after' && (dimensions.body > dimensions.viewport || dimensions.document > dimensions.viewport)) throw Error('Horizontal page overflow at ' + engine + ' ' + width);
      await page.screenshot({ path: path.join(artifacts, phase + '-table-' + engine + '-' + width + '.png') });
      if (engine === 'chromium' && [390, 1440].includes(width)) {
        await page.screenshot({ path: path.join(pictures, phase + '-table-' + width + '.png') });
      }
      await page.close();
    }
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
