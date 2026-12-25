import { createRequire } from 'node:module';
const require = createRequire('/Users/rico/Git/runsheet.favor.church/package.json');
const { chromium } = require('playwright');
const fs = await import('node:fs/promises');
const base = process.env.BASE || 'http://127.0.0.1:8521';
const SIZES = { w320: [320, 568], w390: [390, 844], w820: [820, 1180], w1280: [1280, 800] };
const browser = await chromium.launch();
async function open(q, size = 'w1280', opts = {}) {
  const [w, h] = SIZES[size];
  const touch = w < 900;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: w < 600, reducedMotion: opts.reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push(String(e).slice(0, 200)));
  await page.goto(base + '/?' + q + '&capture=1', { waitUntil: 'load', timeout: 180000 });
  await page.waitForSelector('.v3-shell, .v3-ws, .v3-app, main', { timeout: 120000 });
  await page.waitForTimeout(opts.settle || 1800);
  return page;
}
const out = process.argv[2];
const spec = JSON.parse(await fs.readFile(process.argv[3], 'utf8'));
await fs.mkdir(out, { recursive: true });
for (const s of spec) {
  for (const size of s.sizes || Object.keys(SIZES)) {
    let page;
    try {
      page = await open(s.q, size, { reduced: s.reduced });
      for (const a of s.actions || []) {
        if (a.click) await page.locator(a.click).first().click({ timeout: 8000 });
        if (a.press) await page.keyboard.press(a.press);
        await page.waitForTimeout(a.wait || 500);
      }
      const info = await page.evaluate(() => ({ look: document.documentElement.getAttribute('data-look') || 'green', nav: getComputedStyle(document.documentElement).getPropertyValue('--nav-bg').trim(), dialog: !!document.querySelector('[role=dialog][aria-modal=true]') }));
      await page.screenshot({ path: out + '/' + s.name + '-' + size.slice(1) + '.png' });
      console.log('ok', s.name, size, JSON.stringify(info), page.errs.length ? page.errs : '');
    } catch (e) { console.log('FAIL', s.name, size, String(e).slice(0, 300)); }
    await page?.context().close();
  }
}
await browser.close();
