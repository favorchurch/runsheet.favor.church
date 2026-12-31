// Captures for the 671 prototype. From the repo root: node <tools>/shot.mjs <outDir> <spec.json> [name filter]
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/package.json');
const { chromium } = require('playwright');
const fs = await import('node:fs/promises');
const base = process.env.BASE || 'http://127.0.0.1:8671';
const out = process.argv[2];
const spec = JSON.parse(await fs.readFile(process.argv[3], 'utf8'));
const only = process.argv[4];
await fs.mkdir(out, { recursive: true });
const SIZES = { 390: [390, 844], 820: [820, 1180], 1440: [1440, 900], 1280: [1280, 780] };
const browser = await chromium.launch();
const results = [];
const cell = (rc) => '[data-cell="' + rc + '"]';
for (const s of spec) {
  for (const size of s.sizes) {
    const name = size + '-' + s.name;
    if (only && !name.includes(only)) continue;
    const [w, h] = SIZES[size];
    const touch = s.touch ?? size < 900;
    const ctx = await browser.newContext({ viewport: { width: w, height: s.h || h }, hasTouch: touch, isMobile: touch && size < 600, deviceScaleFactor: s.dpr || 2, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
    try {
      await page.goto(base + '/?' + s.q + '&capture=1', { waitUntil: 'load', timeout: 180000 });
      await page.waitForSelector(s.wait || '.v3-bk-grid tbody tr', { timeout: 120000 });
      await page.waitForTimeout(s.settle || 1200);
      const notes = [];
      for (const a of s.actions || []) {
        const mods = a.mods || [];
        if (a.click) await page.locator(a.click).first().click({ timeout: 8000, modifiers: mods });
        if (a.cell) await page.locator(cell(a.cell)).first().click({ timeout: 8000, modifiers: mods, position: a.pos });
        if (a.dbl) await page.locator(cell(a.dbl)).first().dblclick({ timeout: 8000 });
        if (a.rclick) await page.locator(cell(a.rclick)).first().click({ timeout: 8000, button: 'right' });
        if (a.tap) await page.locator(a.tap).first().tap({ timeout: 8000 });
        if (a.tapCell) await page.locator(cell(a.tapCell)).first().tap({ timeout: 8000 });
        if (a.drag) {
          const from = await page.locator(cell(a.drag[0])).first().boundingBox();
          const to = await page.locator(cell(a.drag[1])).first().boundingBox();
          await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
          await page.mouse.down();
          await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
          if (!a.hold) await page.mouse.up();
        }
        if (a.type) await page.keyboard.type(a.type);
        if (a.press) for (let i = 0; i < (a.times || 1); i++) await page.keyboard.press(a.press);
        if (a.eval) notes.push(await page.evaluate(a.eval));
        if (a.scroll) await page.evaluate(([x, y]) => { const el = document.querySelector('.v3-bk-wrap'); el.scrollTo(x === null ? el.scrollLeft : x, y === null ? el.scrollTop : y === 'end' ? el.scrollHeight : y); }, a.scroll);
        await page.waitForTimeout(a.wait || 350);
        if (a.shot) await page.screenshot({ path: out + '/' + name + '-' + a.shot + '.png', clip: a.clip ? { x: a.clip[0], y: a.clip[1], width: a.clip[2], height: a.clip[3] } : undefined });
      }
      if (!s.noshot) await page.screenshot({ path: out + '/' + name + '.png' });
      results.push({ name, q: s.q, notes, errs });
      console.log('ok', name, errs.length ? JSON.stringify(errs.slice(0, 3)) : '', notes.length ? JSON.stringify(notes).slice(0, 400) : '');
    } catch (e) {
      console.log('FAIL', name, String(e).slice(0, 400), JSON.stringify(errs.slice(0, 3)));
      results.push({ name, fail: String(e).slice(0, 300), errs });
      await page.screenshot({ path: out + '/' + name + '-FAIL.png' }).catch(() => {});
    }
    await ctx.close();
  }
}
await browser.close();
await fs.writeFile(out + '/results-' + (only || 'all') + '.json', JSON.stringify(results, null, 1));
