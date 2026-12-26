// node shot.mjs <out> [regex]   BASE defaults to http://127.0.0.1:8543
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
const require = createRequire((process.env.REPO_ROOT || '/Users/rico/Git/runsheet.favor.church') + '/package.json');
const { chromium } = require('playwright');
const base = process.env.BASE || 'http://127.0.0.1:8543';
const [out, only] = process.argv.slice(2);
if (!(await fetch(base + '/?s=d')).ok) { console.error('the studio does not build'); process.exit(1); }
const scenes = JSON.parse(await fs.readFile(new URL('../studio/app/scenes.json', import.meta.url)));
const SIZES = { 390: [390, 844], 820: [820, 1180], 1440: [1440, 900] };
let list = Object.values(scenes).flat().map(([, q]) => ({ q, name: q.replace(/&show=|&q=/g, '-') }));
for (const q of ['b', 'c', 'c-home', 'c-sheet-viewer', 'd', 'a-review']) list.push({ q: q + '&look=classic', name: q + '-classic' });
for (const q of ['b', 'd', 'd-table']) list.push({ q: q + '&size=3', name: q + '-largest' });
list.push({ q: 'd-table', name: 'd-table-foot', foot: true });
if (only) list = list.filter((s) => new RegExp(only).test(s.name));
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch();
const jobs = list.flatMap((s) => Object.keys(SIZES).map((size) => ({ ...s, size })));
const lines = [];
await Promise.all([0].map(async () => {
  for (let job; (job = jobs.shift()); ) {
    const [width, height] = SIZES[job.size];
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 900, isMobile: width < 600, reducedMotion: 'reduce', timezoneId: 'Asia/Manila' });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
    try {
      await page.goto(base + '/?s=' + job.q, { waitUntil: 'load', timeout: 120000 });
      await page.waitForSelector('.v3-shell, .v3-app, main', { timeout: 60000 });
      await page.waitForTimeout(1300);
      if (job.foot) { await page.locator('.v3-bk-foot').scrollIntoViewIfNeeded(); await page.evaluate(() => { const f = document.querySelector('.v3-bk-foot'); let p = f; while ((p = p.parentElement)) p.scrollTop = p.scrollHeight; window.scrollTo(0, 1e6); }); await page.waitForTimeout(300); }
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await page.screenshot({ path: out + '/' + job.name + '-' + job.size + '.png' });
      if (wide > 0 || errs.length) lines.push(job.name + ' ' + job.size + ' wider by ' + wide + ' ' + errs.join(' | '));
    } catch (e) { lines.push('FAIL ' + job.name + ' ' + job.size + ' ' + String(e).slice(0, 200)); }
    await ctx.close();
  }
}));
await browser.close();
console.log(list.length + ' scenes, ' + lines.length + ' problems');
console.log(lines.join('\n'));
