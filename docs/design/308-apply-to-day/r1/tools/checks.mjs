import { createRequire } from 'node:module';
const require = createRequire('/Users/rico/Git/runsheet.favor.church/package.json');
const { chromium } = require('playwright');
const fs = await import('node:fs/promises');
const base = process.env.BASE || 'http://127.0.0.1:8308';
const browser = await chromium.launch();
const checks = [];
const ok = (label, pass, note) => { checks.push({ label, pass: !!pass, ...(note !== undefined ? { note: String(note).slice(0, 300) } : {}) }); console.log(pass ? 'ok  ' : 'FAIL', label, pass ? '' : (note ?? '')); };
let p;
async function open(q, w = 1440, h = 900) {
  if (p) await p.context().close();
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, isMobile: w < 600 });
  p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 200)));
  await p.goto(base + '/?' + q, { waitUntil: 'load', timeout: 90000 });
  await p.waitForSelector('.v3-ws', { timeout: 60000 }); await p.waitForTimeout(1500);
}
const line = () => p.locator('.v3-ap-line');
const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();
const dlg = () => p.locator('.v3-sheet[role=dialog], [role=dialog].v3-sheet, .v3-sheet').last();
const row = (t) => p.locator('.v3-bk-grid tbody tr').filter({ has: p.locator('th textarea', { hasText: t }) }).first();
async function cell(loc, value) { await loc.dblclick(); await p.waitForTimeout(300); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type(value); await p.keyboard.press('Enter'); await p.waitForTimeout(1600); }
const section = async (name, fn) => { try { await fn(); } catch (e) { ok('RUN ERROR in ' + name, false, String(e).slice(0, 300)); await p.screenshot({ path: 'tools/err-' + name + '.png' }).catch(() => {}); } };

await section('bulk', async () => {
  await open('s=play&bulk=1');
  ok('No line before anything is saved', (await line().count()) === 0);
  const top0 = await p.locator('.v3-bk-grid').evaluate((e) => e.getBoundingClientRect().top);
  await cell(row('Fast Songs').locator('td').first(), '20');
  ok('A saved duration shows the line', (await line().count()) === 1);
  ok('One change is worded in the singular', (await text(line())).startsWith('Apply this change to the 2 other services today? Review'), await text(line()));
  const top1 = await p.locator('.v3-bk-grid').evaluate((e) => e.getBoundingClientRect().top);
  ok('The table moves down by the line only', Math.abs(top1 - top0 - 45) <= 1, top1 - top0);
  await cell(row('MC2').locator('th'), 'MC2 and Offering');
  ok('A second save joins the same line', (await text(line())).startsWith('Apply these changes'), await text(line()));
  await p.locator('.v3-ap-rev').click(); await p.waitForTimeout(500);
  const t = await text(dlg());
  ok('Sheet lists the edit and the rename', t.includes('Fast Songs Duration') && t.includes('Rename MC2 to MC2 and Offering'), t);
  ok('Every box is ticked', await p.evaluate(() => [...document.querySelectorAll('.v3-sheet input[type=checkbox]')].every((b) => b.checked)));
  ok('Focus moves into the sheet', await p.evaluate(() => !!document.activeElement.closest('.v3-sheet')));
  await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  ok('Escape closes the sheet, keeps the line, returns focus to Review', (await p.locator('.v3-ap-svcs').count()) === 0 && (await line().count()) === 1 && await p.evaluate(() => document.activeElement.classList.contains('v3-ap-rev')), await p.evaluate(() => document.activeElement.className));
  await p.locator('.v3-ap-rev').click(); await p.waitForTimeout(500); await p.goBack(); await p.waitForTimeout(600);
  ok('Back closes the sheet and stays on the runsheet', (await p.locator('.v3-ap-svcs').count()) === 0 && (await p.locator('.v3-bk-grid').count()) === 1);
  await cell(row('Fast Songs').locator('td').first(), '15');
  await p.locator('.v3-ap-rev').click(); await p.waitForTimeout(500);
  ok('Putting a value back takes it off the list', !(await text(dlg())).includes('Fast Songs') && (await p.locator('.v3-ap-set input').count()) === 1, await text(dlg()));
  await p.locator('.v3-ap-svcs input').nth(1).click();
  ok('Unticking a service changes the button', (await text(dlg())).includes('Apply 1 change to 1 service'), await text(dlg()));
  await p.locator('.v3-sheet-f .v3-btn').click(); await p.waitForTimeout(400);
  ok('Applying shows a busy button', (await text(p.locator('.v3-sheet-f'))).includes('Applying'));
  await p.waitForTimeout(1400);
  ok('After applying: sheet and line gone, toast names the service', (await p.locator('.v3-ap-svcs').count()) === 0 && (await line().count()) === 0 && (await p.getByText('Applied to 11AM.').count()) > 0);
  await cell(row('MC1').locator('td').first(), '4');
  ok('The next save offers again', (await line().count()) === 1);
  await p.locator('.v3-ap-line [aria-label=Dismiss]').click(); await p.waitForTimeout(300);
  ok('Dismiss removes the line', (await line().count()) === 0);
  await cell(row('MC1').locator('td').first(), '6');
  await p.locator('.v3-ap-rev').click(); await p.waitForTimeout(400);
  ok('A dismissed change is not offered twice, only the new save', (await p.locator('.v3-ap-set input').count()) === 1, await text(dlg()));
  ok('No page errors in Bulk edit', p.errs.length === 0, p.errs.join('|'));
});
await section('timeline', async () => {
  await open('s=play');
  await p.getByText('Just A Minute', { exact: true }).first().click(); await p.waitForTimeout(700);
  await p.locator('[aria-label="More actions for Just A Minute"]').first().click(); await p.waitForTimeout(400);
  await p.getByRole('menuitem', { name: /^Delete/ }).first().click(); await p.waitForTimeout(700);
  const confirm = p.locator('.v3-sheet-f .v3-btn, .v3-sheet button').filter({ hasText: /^Delete/ });
  if (await confirm.count()) { await confirm.first().click(); }
  await p.waitForTimeout(1800);
  ok('A delete in the Timeline shows the line', (await line().count()) === 1);
  await p.locator('.v3-ap-rev').click(); await p.waitForTimeout(500);
  ok('The sheet lists the delete', (await text(dlg())).includes('Delete Just A Minute'), await text(dlg()));
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  const undo = p.getByRole('button', { name: 'Undo', exact: true });
  if (await undo.count()) { await undo.first().click(); await p.waitForTimeout(1500); ok('Undoing the delete removes the line', (await line().count()) === 0); }
  else ok('Undoing the delete removes the line', false, 'no Undo button found');
});
await section('failure', async () => {
  await open('s=failed');
  const t = await text(dlg());
  ok('Part failure shows only what is left', t.includes('Everything else was applied. 1 change is left.') && (await p.locator('.v3-ap-set input').count()) === 1 && t.includes('Try again'), t);
  await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  ok('Closing after a part failure keeps the change on offer', (await line().count()) === 1 && (await text(line())).includes('Apply this change to the 4PM service today?'), (await line().count()) ? await text(line()) : 'gone');
  await p.locator('.v3-ap-rev').click(); await p.waitForTimeout(500); await p.locator('.v3-sheet-f .v3-btn').click(); await p.waitForTimeout(1700);
  ok('Try again finishes it', (await line().count()) === 0 && (await p.getByText('Applied to 4PM.').count()) > 0);
});
await section('states', async () => {
  for (const [q, n] of [['s=viewer', 'view-only person'], ['s=offline', 'offline'], ['s=dismissed', 'dismissed']]) { await open(q); ok('No line: ' + n, (await line().count()) === 0); }
  await open('s=sheet&untick=all'); await p.waitForTimeout(800);
  ok('Nothing ticked: Apply is disabled', await p.locator('.v3-sheet-f .v3-btn').evaluate((b) => b.disabled || b.getAttribute('aria-disabled') === 'true'));
  await open('s=error'); await p.getByRole('button', { name: 'Try again' }).click(); await p.waitForTimeout(400);
  ok('Try again after a read error shows the list', (await p.locator('.v3-ap-set input').count()) === 4);
});
for (const [n, w, h] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 900]]) await section(n, async () => {
  await open('s=offer', w, h);
  const m = await p.evaluate(() => { const l = document.querySelector('.v3-ap-line'), r = l.querySelector('.v3-ap-rev').getBoundingClientRect(), x = l.querySelector('[aria-label=Dismiss]').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, h: l.getBoundingClientRect().height, rw: r.width, rh: r.height, xw: x.width, xh: x.height }; });
  ok(n + ': one 44px line, no sideways scroll', m.over <= 0 && m.h <= 46, JSON.stringify(m));
  ok(n + ': Review and Dismiss are at least 44px', Math.min(m.rw, m.rh, m.xw, m.xh) >= 43.5, JSON.stringify(m));
  await p.mouse.move(w / 2, h / 2); await p.evaluate(() => { const s = document.querySelector('.v3-main') ; window.scrollTo(0, 500); s && s.scrollTo(0, 500); }); await p.waitForTimeout(500);
  const s = await p.evaluate(() => { const l = document.querySelector('.v3-ap-line').getBoundingClientRect(); const hd = [...document.querySelectorAll('.v3-ws *')].filter((e) => getComputedStyle(e).position === 'sticky' && !e.closest('.v3-ws-top') && e.getBoundingClientRect().height > 0).map((e) => [String(e.className).slice(0, 30), Math.round(e.getBoundingClientRect().top)]); return { top: l.top, bottom: l.bottom, hd, y: scrollY }; });
  ok(n + ': the line stays with the header while scrolling and nothing sticks under it', s.top > 40 && s.top < 200 && s.hd.every(([, t]) => t >= s.bottom - 1), JSON.stringify(s));
  await p.locator('.v3-ap-rev').focus();
  const contrast = await p.evaluate(() => { const px = (c) => { const k = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); k.fillStyle = c; k.fillRect(0, 0, 1, 1); return [...k.getImageData(0, 0, 1, 1).data].slice(0, 3); }; const L = (c) => { const [r, g, b] = px(c).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }; const R = (a, b) => { const [x, y] = [L(a), L(b)].sort((m, n) => n - m); return +((x + 0.05) / (y + 0.05)).toFixed(2); }; const l = document.querySelector('.v3-ap-line'), bg = getComputedStyle(l).backgroundColor; return { text: R(getComputedStyle(l).color, bg), review: R(getComputedStyle(l.querySelector('.v3-ap-rev')).color, bg), x: R(getComputedStyle(l.querySelector('[aria-label=Dismiss]')).color, bg) }; });
  ok(n + ': line contrast is at least 4.5:1', Math.min(contrast.text, contrast.review, contrast.x) >= 4.5, JSON.stringify(contrast));
  await open('s=long', w, h);
  const c2 = await p.evaluate(() => { const L = (c) => { const m = c.match(/[\d.]+/g).map(Number).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; }; const bg = getComputedStyle(document.querySelector('.v3-sheet')).backgroundColor; return [...document.querySelectorAll('.v3-sheet :is(.v3-ap-warn,.v3-ap-f,del,ins,.v3-ap-added)')].map((e) => { const [x, y] = [L(getComputedStyle(e).color), L(bg)].sort((a, b) => b - a); return +((x + 0.05) / (y + 0.05)).toFixed(2); }); });
  ok(n + ': sheet text contrast is at least 4.5:1', c2.length > 5 && Math.min(...c2) >= 4.5, Math.min(...c2));
  ok(n + ': a long list scrolls inside the sheet and the button stays in view', await p.evaluate(() => { const b = document.querySelector('.v3-sheet-b'), f = document.querySelector('.v3-sheet-f').getBoundingClientRect(); return b.scrollHeight > b.clientHeight && f.bottom <= innerHeight + 1 && b.scrollWidth <= b.clientWidth; }));
});
await browser.close();
const failed = checks.filter((c) => !c.pass).length;
await fs.writeFile(process.argv[2], JSON.stringify({ base, at: new Date().toISOString(), total: checks.length, failed, checks }, null, 1));
console.log(checks.length + ' checks, ' + failed + ' failed');
