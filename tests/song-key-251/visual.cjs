const { chromium, webkit } = require('playwright');
const path = require('path');
const [port, phase] = process.argv.slice(2);
const out = path.resolve('docs/v3/251-song-key-build/read');
(async () => {
  for (const [engine, browserType] of Object.entries(phase === 'before' ? { chromium } : { chromium, webkit })) {
    const browser = await browserType.launch();
    for (const width of (phase === 'before' ? [390, 1440] : [360, 390, 820, 1440])) {
      const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 } });
      for (const [scene, route] of Object.entries({ cards: 'read', editor: 'editor', table: 'table' })) {
        await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-${route}`, { timeout: 120000 });
        await page.getByText('A Long Made Up Song Title For The Service', { exact: false }).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(700);
        const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, body: document.body.scrollWidth, document: document.documentElement.scrollWidth }));
        console.log(`${phase} ${engine} ${width} ${scene}: ${JSON.stringify(dimensions)}`);
        if (phase === 'after' && (dimensions.body > dimensions.viewport || dimensions.document > dimensions.viewport)) throw Error('Horizontal page overflow');
        if (engine === 'chromium' && [390, 1440].includes(width)) {
          if (scene === 'cards') await page.getByText('A Long Made Up Song Title For The Service', { exact: false }).first().scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(out, `${phase}-${scene}-${width}.png`) });
        }
      }
      await page.close();
    }
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
