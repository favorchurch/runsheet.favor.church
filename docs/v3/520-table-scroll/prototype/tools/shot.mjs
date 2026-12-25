// Captures and measurements for the 520 prototype. node shot.mjs <outDir> <spec.json>
import { createRequire } from 'node:module';
// Run from the repo root so Playwright resolves from the repo's own node_modules.
const require = createRequire(process.cwd() + '/package.json');
const { chromium } = require('playwright');
const fs = await import('node:fs/promises');
const base = process.env.BASE || 'http://127.0.0.1:8520';
const out = process.argv[2];
const spec = JSON.parse(await fs.readFile(process.argv[3], 'utf8'));
await fs.mkdir(out, { recursive: true });
const SIZES = { 320: [320, 640], 390: [390, 844], 820: [820, 1180], 900: [900, 700], 1280: [1280, 780], 1440: [1440, 900] };
const browser = await chromium.launch();
const results = [];
// What a person can read: activity rows wholly between the column headings and the bottom edge of the table's room.
const measure = () => {
  const wrap = document.querySelector('.v3-bk-wrap');
  if (!wrap) return null;
  const box = wrap.getBoundingClientRect();
  const head = wrap.querySelector('.v3-bk-grid thead th').getBoundingClientRect();
  const foot = wrap.querySelector('.v3-bk-foot');
  const pinned = foot && parseFloat(getComputedStyle(foot).bottom) === 0;
  const tab = document.querySelector('.v3-tabbar');
  const tabTop = tab && getComputedStyle(tab).display !== 'none' ? tab.getBoundingClientRect().top : Infinity;
  const floor = Math.min(pinned ? foot.getBoundingClientRect().top : box.bottom, tabTop, innerHeight);
  const rows = [...wrap.querySelectorAll('tbody tr[data-row]')].map((r) => r.getBoundingClientRect());
  const whole = rows.filter((r) => r.top >= head.bottom - 0.5 && r.bottom <= floor + 0.5).length;
  const part = rows.filter((r) => r.bottom > head.bottom + 1 && r.top < floor - 1).length;
  const lead = wrap.querySelector('.v3-bk-lead') || document.querySelector('.v3-ws-bulk > .v3-ws-top');
  const kr = document.querySelector('.v3-kr');
  const lay = document.querySelector('.v3-wsbar-lay');
  const layBox = lay ? lay.getBoundingClientRect() : null;
  return {
    whole, part, rows: rows.length, scrollTop: Math.round(wrap.scrollTop), scrollLeft: Math.round(wrap.scrollLeft),
    headTop: Math.round(head.top), headBottom: Math.round(head.bottom), floor: Math.round(floor), room: Math.round(floor - head.bottom),
    leadLeft: lead ? Math.round(lead.getBoundingClientRect().left) : null, leadTop: lead ? Math.round(lead.getBoundingClientRect().top) : null,
    leadW: lead ? Math.round(lead.getBoundingClientRect().width) : null, krH: kr ? Math.round(kr.getBoundingClientRect().height) : null,
    docScroll: Math.round(document.scrollingElement.scrollTop), docWide: document.documentElement.scrollWidth > innerWidth,
    lay: layBox ? { left: Math.round(layBox.left), right: Math.round(layBox.right), top: Math.round(layBox.top), w: Math.round(layBox.width), h: Math.round(layBox.height), inView: layBox.left >= 0 && layBox.right <= innerWidth + 0.5 && layBox.bottom > 0 } : null,
    btns: [...document.querySelectorAll('.v3-wsbar-li')].map((b) => { const r = b.getBoundingClientRect(); const l = b.querySelector('.v3-wsbar-ln'); return { w: Math.round(r.width), h: Math.round(r.height), text: l ? l.textContent : null, lines: l ? Math.round(l.getBoundingClientRect().height / parseFloat(getComputedStyle(l).lineHeight)) : null, font: l ? getComputedStyle(l).fontSize : null, pressed: b.getAttribute('aria-pressed') }; }),
    more: (() => { const m = document.querySelector('.v3-bk-more'); if (!m || getComputedStyle(m).display === 'none') return null; const r = m.getBoundingClientRect(); return { top: Math.round(r.top), right: Math.round(innerWidth - r.right) }; })(),
  };
};
for (const s of spec) {
  for (const size of s.sizes) {
    const [w, h] = SIZES[size];
    const touch = s.touch ?? size < 900;
    const ctx = await browser.newContext({ viewport: { width: w, height: s.h || h }, hasTouch: touch, isMobile: touch && size < 600, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    const name = size + '-' + s.name;
    try {
      await page.goto(base + '/?' + s.q + '&capture=1', { waitUntil: 'load', timeout: 180000 });
      await page.waitForSelector(s.wait || '.v3-bk-grid tbody tr, .v3-ws-tl', { timeout: 120000 });
      await page.waitForTimeout(s.settle || 1200);
      const steps = [];
      for (const a of s.actions || []) {
        if (a.click) await page.locator(a.click).first().click({ timeout: 8000 });
        if (a.tap) await page.locator(a.tap).first().tap({ timeout: 8000 });
        if (a.type) await page.keyboard.type(a.type);
        if (a.press) for (let i = 0; i < (a.times || 1); i++) await page.keyboard.press(a.press);
        if (a.wheel) { const p = a.at || [w / 2, (s.h || h) / 2]; await page.mouse.move(p[0], p[1]); for (let i = 0; i < (a.times || 1); i++) { await page.mouse.wheel(a.wheel[0], a.wheel[1]); await page.waitForTimeout(60); } }
        if (a.swipe) { const cdp = await ctx.newCDPSession(page); await cdp.send('Input.synthesizeScrollGesture', { x: a.at?.[0] ?? w / 2, y: a.at?.[1] ?? (s.h || h) / 2, xDistance: a.swipe[0], yDistance: a.swipe[1], gestureSourceType: 'touch', speed: 1200 }); }
        if (a.eval) await page.evaluate(a.eval);
        await page.waitForTimeout(a.wait || 400);
        if (a.measure) steps.push({ step: a.measure, ...(await page.evaluate(measure)) });
        if (a.shot) await page.screenshot({ path: out + '/' + name + '-' + a.shot + '.png' });
      }
      const m = await page.evaluate(measure);
      if (!s.noshot) await page.screenshot({ path: out + '/' + name + '.png' });
      results.push({ name, q: s.q, ...m, steps, errs });
      console.log('ok', name, m ? 'whole=' + m.whole + ' room=' + m.room : '', errs.length ? errs : '');
    } catch (e) {
      console.log('FAIL', name, String(e).slice(0, 300));
      results.push({ name, fail: String(e).slice(0, 300), errs });
      await page.screenshot({ path: out + '/' + name + '-FAIL.png' }).catch(() => {});
    }
    await ctx.close();
  }
}
await browser.close();
await fs.writeFile(out + '/results.json', JSON.stringify(results, null, 1));
