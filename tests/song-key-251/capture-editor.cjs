const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

/**
 * Pictures of the song line in Edit activity (issue 251): the key selector and the edit button, at 390, 820 and 1440.
 *   node tests/song-key-251/capture-editor.cjs <after|before> <port> <out folder>
 */
const [mode, port, out] = process.argv.slice(2);
if (!['after', 'before'].includes(mode) || !port || !out) throw new Error('usage: capture-editor.cjs <after|before> <port> <out folder>');
const outDir = path.resolve(out);
fs.mkdirSync(outDir, { recursive: true });

const scenes = {
  // A short name whose keys stand in the title, a long name with its own keys, and no key at all.
  'title-keys': { card: 'A Long Made Up Song Title For The Service', clear: false },
  'long-name': { card: 'Evening Worship Set', clear: false },
  'no-key': { card: 'Evening Worship Set', clear: true },
};

(async () => {
  const browser = await chromium.launch();
  for (const width of [390, 820, 1440]) {
    for (const [name, scene] of Object.entries(scenes)) {
      const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 } });
      await page.goto(`http://127.0.0.1:${port}/dev/v3/S251-edit`, { waitUntil: 'networkidle', timeout: 240_000 });
      await page.waitForSelector('.v3-sk-btn', { timeout: 30_000 });
      await page.locator('.v3-act', { hasText: scene.card }).first().getByRole('button', { name: 'Edit', exact: true }).click();
      const line = page.locator('.v3-ed-songs li').first();
      await line.waitFor();
      if (scene.clear) {
        await line.locator('.v3-sk-btn').click();
        await page.getByRole('dialog', { name: 'Key for this service' }).getByRole('button', { name: 'Clear', exact: true }).click();
      }
      await page.waitForTimeout(600);
      await line.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      const sizes = await line.evaluate((li) => ({
        line: [li.clientWidth, li.scrollWidth],
        page: [document.documentElement.clientWidth, document.documentElement.scrollWidth],
        parts: [...li.querySelectorAll('button')].map((b) => {
          const r = b.getBoundingClientRect();
          return [b.getAttribute('aria-label') ?? b.textContent, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(' | ');
        }),
      }));
      console.log(mode, name, width, JSON.stringify(sizes));
      await page.screenshot({ path: path.join(outDir, `${mode}-editor-${name}-${width}.png`) });
      await page.close();
    }
  }
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
