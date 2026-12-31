import { createRequire } from 'node:module';
const require = createRequire('/Users/rico/Git/runsheet.favor.church/package.json');
const { chromium } = require('playwright');
const fs = await import('node:fs/promises');
const base = process.env.BASE || 'http://127.0.0.1:8669';
const out = process.argv[2];
const spec = JSON.parse(await fs.readFile(process.argv[3], 'utf8'));
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch();
const SIZES = { phone: [390, 844], tablet: [820, 1180], desktop: [1440, 900] };
for (const s of spec) {
  for (const size of s.sizes || Object.keys(SIZES)) {
    const [w, h] = SIZES[size];
    const touch = size !== 'desktop';
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: size === 'phone', deviceScaleFactor: s.dpr || 1 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    try {
      await page.goto(base + (s.path || '/songs') + (s.q ? '?' + s.q : ''), { waitUntil: 'load', timeout: 120000 });
      await page.waitForSelector(s.wait || '.v3-shell, .v3-ws, main, .v3', { timeout: 60000 });
      await page.waitForTimeout(s.settle || 1500);
      for (const a of s.actions || []) {
        if (a.click) await page.locator(a.click).first().click({ timeout: 8000 });
        if (a.tap) await page.locator(a.tap).first().tap({ timeout: 8000 });
        if (a.type) await page.keyboard.type(a.type);
        if (a.press) await page.keyboard.press(a.press);
        if (a.hover) await page.locator(a.hover).first().hover();
        if (a.eval) await page.evaluate(a.eval);
        await page.waitForTimeout(a.wait || 350);
      }
      await page.screenshot({ path: out + '/' + size + '-' + s.name + '.png', fullPage: !!s.full });
      console.log('ok', size, s.name, errs.length ? errs : '');
    } catch (e) { console.log('FAIL', size, s.name, String(e).slice(0, 300)); await page.screenshot({ path: out + '/' + size + '-' + s.name + '-FAIL.png' }).catch(()=>{}); }
    await ctx.close();
  }
}
await browser.close();