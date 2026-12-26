// node checks.mjs <out.json>   ENGINE=webkit for Safari's engine
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
const require = createRequire((process.env.REPO_ROOT || '/Users/rico/Git/runsheet.favor.church') + '/package.json');
const engine = process.env.ENGINE || 'chromium';
const browser = await require('playwright')[engine].launch();
const base = process.env.BASE || 'http://127.0.0.1:8543';
if (!(await fetch(base + '/?s=d')).ok) { console.error('the studio does not build'); process.exit(1); }
const results = [];
const ok = (name, pass, got) => { results.push({ name, pass: Boolean(pass), got }); };
async function open(q, width, height = 844, more = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 900, reducedMotion: 'reduce', timezoneId: 'Asia/Manila', ...more });
  const page = await ctx.newPage();
  await page.goto(base + '/?s=' + q, { waitUntil: 'load' });
  await page.waitForSelector('.v3-shell, .v3-app, main');
  await page.waitForTimeout(900);
  return page;
}
const part = async (name, run) => { try { await run(); } catch (e) { ok(name + ' ran', false, String(e).slice(0, 240)); } };
const titles = (page) => page.locator('.v3-svcs-grp .v3-row-t').allTextContents();
for (const width of [320, 390, 820, 1440]) await part('B ' + width, async () => {
  const page = await open('b', width);
  const line = await page.locator('.p5-fl').boundingBox();
  ok('B line is 44 high at ' + width, line.height === 44, line);
  const tops = await page.locator('.p5-chip').evaluateAll((els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))]);
  ok('B words sit on one line at ' + width, tops.length === 1, tops);
  await page.locator('.p5-fl input').fill('a long filter that keeps on going and going');
  const typed = await page.locator('.p5-fl').boundingBox();
  ok('B line stays 44 while typing at ' + width, typed.height === 44, typed);
  ok('B page not wider at ' + width, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.context().close();
});
await part('B address', async () => {
  const page = await open('b', 390);
  const all = await titles(page);
  await page.getByRole('button', { name: 'Presence', exact: true }).click();
  await page.waitForTimeout(200);
  const some = await titles(page);
  ok('B Presence shows only Presence', some.length > 0 && some.every((t) => t.includes('Presence')) && some.length < all.length, some);
  ok('B address holds the word', page.url().includes('show=presence'), page.url());
  await page.locator('.p5-fl input').fill('30');
  await page.waitForTimeout(150);
  ok('B typing narrows the word and is in the address', (await titles(page)).length === 1 && page.url().includes('q=30'), [await titles(page), page.url()]);
  await page.reload(); await page.waitForTimeout(1200);
  ok('B reload keeps the filter', (await titles(page)).length === 1 && (await page.locator('.p5-chip[aria-pressed=true]').textContent()) === 'Presence');
  await page.goBack(); await page.waitForTimeout(400);
  ok('B Back takes the word off', (await titles(page)).length === all.length, [await titles(page), page.url()]);
  await page.goForward(); await page.waitForTimeout(400);
  ok('B Forward puts it back', page.url().includes('show=presence') && (await titles(page)).length === 1);
  await page.locator('.p5-fl input').focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  ok('B Escape empties the box, the word stays', !page.url().includes('q=') && page.url().includes('show=presence'), page.url());
  await page.context().close();
});
await part('B empty', async () => {
  const page = await open('b&q=retreat', 390);
  ok('B nothing found says so', await page.getByText('No services match “retreat”.').isVisible());
  await page.getByRole('button', { name: 'Clear filter' }).click(); await page.waitForTimeout(200);
  ok('B Clear filter brings all back', (await titles(page)).length > 8);
  await page.getByRole('button', { name: 'Archived' }).click(); await page.waitForTimeout(200);
  ok('B Archived shows the past services', (await titles(page)).length === 3, await titles(page));
  await page.context().close();
});
await part('B touch', async () => {
  const page = await open('b', 390);
  const hit = await page.locator('.p5-chip').first().evaluate((el) => { const r = el.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top - 5); return at === el; });
  ok('B a word takes a tap 5 px above its edge', hit);
  await page.context().close();
});
await part('C', async () => {
  const page = await open('c-brisbane', 390);
  const row = page.locator('.v3-lrow.p5-dark').last();
  const text = await row.innerText();
  ok('C Brisbane reads its own clock and the Manila one', text.includes('8PM') && text.includes('6PM MNL') && text.includes('Global'), text);
  const contrast = await page.evaluate(() => {
    const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((n) => { const x = n / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const r = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return Math.round((x + 0.05) / (y + 0.05) * 10) / 10; };
    const el = document.querySelector('.v3-lrow.p5-dark'); const bg = getComputedStyle(el).backgroundColor; const c = (s) => getComputedStyle(el.querySelector(s)).color;
    const mark = el.querySelector('.p5-gm'); return { title: r(c('.v3-row-t'), bg), meta: r(c('.v3-row-m'), bg), manila: r(c('.v3-gl-mnl'), bg), mark: r(getComputedStyle(mark).color, getComputedStyle(mark).backgroundColor) };
  });
  ok('C text contrast 4.5 or more', Object.values(contrast).every((n) => n >= 4.5), contrast);
  await page.context().close();
});
await part('C marks', async () => {
  const ratio = (page, sel) => page.evaluate((s) => {
    const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((n) => { const x = n / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const st = getComputedStyle(document.querySelector(s)); const [x, y] = [lum(st.color), lum(st.backgroundColor)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05);
  }, sel);
  for (const look of ['green', 'classic']) {
    const home = await open('c-home-live&look=' + look, 390);
    const live = await ratio(home, '.p5-dark .v3-hd-live');
    ok('C Live badge contrast 4.5, ' + look, live >= 4.5, live);
    await home.context().close();
    for (const s of ['c-sheet-viewer', 'c-sheet-brisbane']) {
      const page = await open(s + '&look=' + look, 390);
      const seen = await page.locator('.v3-ws-top .p5-gm').first().evaluate((el) => { const r = el.getBoundingClientRect(); const at = (x) => { const e = document.elementFromPoint(x, r.top + r.height / 2); return Boolean(e && (e === el || el.contains(e))); }; return at(r.left + 3) && at(r.right - 4); });
      ok('C mark is whole in the phone header, ' + s + ' ' + look, seen);
      ok('C mark contrast, ' + s + ' ' + look, (await ratio(page, '.v3-ws-top .p5-gm')) >= 4.5);
      ok('C a viewer sees no preacher notes, ' + s + ' ' + look, (await page.getByText('Preacher notes').count()) === 0);
      await page.context().close();
    }
  }
});
await part('A phone', async () => {
  for (const s of ['a-menu', 'a-menu-unsaved', 'a-menu-offline']) {
    const page = await open(s, 390);
    const box = await page.getByRole('menu').boundingBox();
    ok('A menu keeps 8 px from both edges, ' + s, box.x >= 8 && box.x + box.width <= 382, box);
    const tall = await page.getByRole('menuitem').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height > 48).length);
    ok('A menu labels stay on one line, ' + s, tall <= (s === 'a-menu-offline' ? 2 : 0), tall);
    await page.context().close();
  }
});
await part('B waiting', async () => {
  for (const width of [390, 820, 1440]) {
    const at = [];
    for (const s of ['b-loading', 'b']) { const page = await open(s, width); at.push((await page.locator('.p5-fl').boundingBox()).y); await page.context().close(); }
    ok('B line does not move when the list arrives, ' + width, Math.abs(at[0] - at[1]) < 1, at);
  }
});
await part('D', async () => {
  const page = await open('d', 390);
  const first = () => page.locator('.v3-ws-list > li').filter({ hasText: 'Huddle' }).first().innerText();
  const was = await first();
  await page.locator('.p5-prep-b').click(); await page.waitForTimeout(400);
  ok('D Save is off until the time changes', await page.getByRole('button', { name: 'Save', exact: true }).isDisabled());
  await page.getByLabel('Prep starts').fill('07:30'); await page.waitForTimeout(150);
  ok('D effect is said before saving', await page.getByText('All move 30 min earlier').isVisible());
  await page.getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(300);
  ok('D Cancel changes nothing', (await first()) === was);
  await page.locator('.p5-prep-b').click(); await page.waitForTimeout(300);
  await page.getByLabel('Prep starts').fill('09:30'); await page.waitForTimeout(150);
  ok('D later than the event is refused', await page.getByRole('button', { name: 'Save', exact: true }).isDisabled());
  await page.getByLabel('Prep starts').fill('07:30'); await page.keyboard.press('Enter'); await page.waitForTimeout(1300);
  ok('D saved: the first activity moved', (await first()).includes('7:30') && (await page.locator('.p5-prep').innerText()).includes('1 hr 30 min before 9:00 AM'), [was, await first(), await page.locator('.p5-prep').innerText()]);
  await page.getByRole('button', { name: 'Undo' }).last().click(); await page.waitForTimeout(400);
  ok('D Undo puts it back', (await first()) === was, await first());
  for (const how of ['Escape', 'Back']) {
    await page.locator('.p5-prep-b').click(); await page.waitForTimeout(400);
    await page.getByLabel('Prep starts').fill('07:45'); await page.waitForTimeout(150);
    if (how === 'Escape') await page.keyboard.press('Escape'); else await page.goBack();
    await page.waitForTimeout(500);
    ok('D ' + how + ' with a changed time asks first', await page.getByText('is not stored yet').isVisible());
    await page.getByRole('button', { name: 'Keep editing' }).click(); await page.waitForTimeout(400);
    ok('D ' + how + ', Keep editing keeps the time', (await page.getByLabel('Prep starts').inputValue()) === '07:45');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Discard' }).click(); await page.waitForTimeout(500);
    ok('D ' + how + ', Discard changes nothing', (await first()) === was && (await page.getByRole('dialog').count()) === 0);
  }
  await page.locator('.p5-prep-b').click(); await page.waitForTimeout(300); await page.goBack(); await page.waitForTimeout(400);
  ok('D Back closes the sheet', (await page.getByRole('dialog').count()) === 0);
  await page.context().close();
});
await part('A', async () => {
  const page = await open('a', 390);
  await page.getByRole('button', { name: 'More actions', exact: true }).first().click(); await page.waitForTimeout(200);
  await page.getByText('Copy rows from another service').click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /9:00 AM · Sun 6 Dec/ }).click(); await page.waitForTimeout(300);
  await page.getByLabel(/^All \d+ rows/).check();
  await page.getByRole('button', { name: 'Preview copy' }).click(); await page.waitForTimeout(300);
  const text = await page.getByRole('dialog').innerText();
  ok('A new rows say where they land', /Row 14, starts/.test(text), text.slice(0, 900));
  ok('A songs show by title, never by number', !/Song #\d/.test(text) && /Anchor of My Soul/.test(text));
  await page.getByRole('button', { name: 'Copy rows', exact: true }).click(); await page.waitForTimeout(1400);
  ok('A done says what happened', /added at the end/.test(await page.locator('.v3-toast').innerText()), await page.locator('.v3-toast').innerText());
  await page.context().close();
});
await browser.close();
const bad = results.filter((r) => !r.pass);
await fs.writeFile(process.argv[2], JSON.stringify(results, null, 1));
console.log(results.length + ' checks in ' + engine + ', ' + bad.length + ' failed'); console.log(JSON.stringify(bad, null, 1));
