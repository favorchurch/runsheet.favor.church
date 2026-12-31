import { createRequire } from 'node:module';
const require = createRequire('/Users/rico/Git/runsheet.favor.church/package.json');
const { chromium, webkit } = require('playwright');
const fs = await import('node:fs/promises');
const base = process.env.BASE || 'http://127.0.0.1:8669';
const browser = await (process.env.ENGINE === 'webkit' ? webkit : chromium).launch();
const checks = [];
const ok = (label, pass, note) => { checks.push({ label, pass: !!pass, ...(note !== undefined && !pass ? { note: String(note).slice(0, 300) } : {}) }); console.log(pass ? 'ok  ' : 'FAIL', label, pass ? '' : (note ?? '')); };
let p;
async function open(q, w = 1440, h = 900, path = '/songs') {
  if (p) await p.context().close();
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, isMobile: w < 600 });
  p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 200)));
  await p.goto(base + path + (q ? '?' + q : ''), { waitUntil: 'load', timeout: 90000 });
  await p.waitForSelector('.v3-shell', { timeout: 60000 }); await p.waitForTimeout(Number(process.env.SETTLE || 1300));
}
const section = async (name, fn) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; try { await fn(); } catch (e) { ok('RUN ERROR in ' + name, false, String(e).slice(0, 300)); } };
const txt = async (s) => (await p.locator(s).first().innerText()).replace(/\s+/g, ' ').trim();
const vis = (s) => p.locator(s).filter({ visible: true });
const sideways = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const scenes = JSON.parse(await fs.readFile(new URL('../studio/app/scenes.json', import.meta.url), 'utf8'));

await section('no sideways scroll', async () => {
  process.env.SETTLE = '700';
  for (const w of [360, 390, 820, 1440]) {
    let worst = 0, where = '';
    for (const list of Object.values(scenes)) for (const [name, q] of list) {
      await open(q, w, w < 600 ? 844 : w < 1000 ? 1180 : 900);
      const over = await sideways(); if (over > worst) { worst = over; where = name; }
      if (p.errs.length) ok('No script error: ' + name + ' at ' + w, false, p.errs[0]);
    }
    ok('Nothing scrolls sideways at ' + w + ' (every scene)', worst <= 0, worst + 'px in ' + where);
  }
  process.env.SETTLE = '';
});
await section('nav', async () => {
  await open('', 390, 844);
  ok('Songs is the fourth tab on a phone, and current', (await p.locator('.v3-tabbar .v3-tab').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim().replace(/ ?\d+$/, '')).join('|').startsWith('Home|Roster|Services|Songs') && (await txt('.v3-tabbar [aria-current=page]')) === 'Songs');
  await open('', 1440, 900);
  ok('Songs is fourth in the rail', (await p.locator('.v3-rail .v3-tab').nth(3).innerText()).trim() === 'Songs');
  await open('state=live', 390, 844); await p.waitForTimeout(1500);
  ok('While a service is live the phone bar holds five tabs, Runsheet last', (await p.locator('.v3-tabbar .v3-tab').count()) === 5 && (await p.locator('.v3-tabbar .v3-tab').last().innerText()).trim() === 'Runsheet' && (await sideways()) <= 0, await p.locator('.v3-tabbar').innerText());
});
await section('open service', async () => {
  const bar = async () => p.evaluate(() => { const tabs = [...document.querySelectorAll('.v3-tabbar .v3-tab')]; return { names: tabs.map((t) => t.querySelector('.v3-lbl').textContent.trim()), current: document.querySelector('.v3-tabbar [aria-current=page] .v3-lbl')?.textContent.trim(), small: tabs.filter((t) => { const r = t.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).length, cut: tabs.filter((t) => { const l = t.querySelector('.v3-lbl'); return l.scrollWidth > l.clientWidth + 1 || l.getBoundingClientRect().right > t.getBoundingClientRect().right + 0.5 || l.getBoundingClientRect().left < t.getBoundingClientRect().left - 0.5; }).length, count: (() => { const c = document.querySelector('.v3-tabbar .v3-count'); if (!c) return null; const r = c.getBoundingClientRect(); return { text: c.textContent.trim(), w: r.width, inside: r.left >= 0 && r.right <= innerWidth }; })(), live: (() => { const d = document.querySelector('.v3-tabbar .v3-live-dot'); if (!d) return null; const r = d.getBoundingClientRect(); return { w: r.width, h: r.height, inside: r.left >= 0 && r.right <= innerWidth }; })() }; });
  for (const w of [360, 390]) {
    await open('', w, 800, '/services/501'); await p.waitForTimeout(600);
    let b = await bar();
    ok('Open service at ' + w + ': five tabs, Runsheet last and marked', b.names.join('|') === 'Home|Roster|Services|Songs|Runsheet' && b.current === 'Runsheet', JSON.stringify(b));
    ok('Open service at ' + w + ': no cut label, every tab at least 44 px, roster number readable, nothing sideways', b.cut === 0 && b.small === 0 && b.count && b.count.text === '1' && b.count.inside && b.count.w >= 14 && (await sideways()) <= 0, JSON.stringify(b));
    await open('live=1', w, 800, '/services/501'); await p.waitForTimeout(1200);
    b = await bar();
    ok('Live service at ' + w + ': Runsheet is the live tab, its dot shows', b.names.length === 5 && b.current === 'Runsheet' && (await p.locator('.v3-tabbar .v3-tab-live').count()) === 1 && b.live && b.live.w >= 6 && b.live.inside && b.cut === 0 && b.small === 0 && (await sideways()) <= 0, JSON.stringify(b));
  }
  await open('', 820, 1180, '/services/501'); await p.waitForTimeout(600);
  ok('Open service on a tablet: five tabs, Runsheet marked', (await bar()).names.length === 5 && (await bar()).current === 'Runsheet');
  await open('', 1440, 900, '/services/501'); await p.waitForTimeout(600);
  ok('Open service on desktop: Runsheet is the marked link in the rail', (await txt('.v3-rail [aria-current=page]')) === 'Runsheet', await p.locator('.v3-rail [aria-current=page]').allInnerTexts());
  await open('as=editor&song=1003', 390, 844);
  ok('Back in Songs with no live service: four tabs', (await p.locator('.v3-tabbar .v3-tab').count()) === 4 && (await txt('.v3-tabbar [aria-current=page]')) === 'Songs');
  await p.locator('.sg-sung-b').tap(); await p.waitForTimeout(900);
  await p.locator('.sg-use').first().tap(); await p.waitForURL(/\/services\//, { timeout: 15000 }); await p.waitForTimeout(1200);
  const b2 = await bar();
  ok('A service opened from a song has the Runsheet tab, marked', b2.names.length === 5 && b2.current === 'Runsheet', JSON.stringify(b2));
});
await section('roles', async () => {
  await open('as=reader&song=1001');
  ok('Reader: no New song, Edit, Add, More, Missing, Doubles or Archived', (await p.getByRole('button', { name: /New song|^Edit$|Add to service|^More$|Missing|Doubles|Archived/ }).count()) === 0);
  await open('as=editor&song=1001');
  ok('Editor: New song, Edit and Add to service', (await vis('.v3-svcs-new').count()) === 1 && (await p.getByRole('button', { name: 'Edit' }).count()) === 1 && (await p.getByRole('button', { name: 'Add to service' }).count()) === 1);
  ok('Editor: no Doubles, no More menu', (await p.getByRole('button', { name: /^Doubles|^More$/ }).count()) === 0);
  await open('song=1001');
  ok('Admin: Doubles and the More menu', (await p.getByRole('button', { name: /^Doubles/ }).count()) === 1 && (await p.getByRole('button', { name: 'More' }).count()) === 1);
});
await section('correct a song on a phone', async () => {
  await open('as=editor', 390, 844);
  await p.getByRole('searchbox').fill('anchor'); await p.waitForTimeout(300);
  await vis('.sg-row').first().tap(); await p.waitForTimeout(500);
  ok('The song opens with its words: Original key', (await txt('.sg-facts')).includes('Original key D'));
  await p.getByRole('button', { name: 'Edit' }).tap(); await p.waitForTimeout(400);
  ok('Save is off until something changes', await p.getByRole('button', { name: 'Save' }).isDisabled());
  ok('The save bar says it is for every campus', (await txt('.sg-save-msg')).includes('every campus'));
  await p.getByLabel('Original key').selectOption('E'); await p.getByLabel('BPM').fill('96');
  await p.getByRole('button', { name: 'Save' }).tap(); await p.waitForTimeout(1500);
  ok('Saved: the song shows the new key and BPM', (await txt('.sg-facts')).includes('Original key E') && (await txt('.sg-facts')).includes('BPM 96'), await txt('.sg-facts'));
  ok('A toast confirms it', (await txt('.v3-toast')).includes('Saved for every campus'));
  await p.goBack(); await p.waitForTimeout(500);
  ok('Back returns to the list, filter kept', (await vis('.sg-row').count()) === 1 && (await p.getByRole('searchbox').inputValue()) === 'anchor');
});
await section('leave with changes', async () => {
  await open('as=editor', 1440, 900);
  await p.locator('.sg-t').first().click(); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Edit' }).click(); await p.waitForTimeout(300);
  await p.getByLabel('Artist').fill('Someone Else');
  await p.goBack(); await p.waitForTimeout(700);
  ok('Back with unsaved changes asks first', (await p.getByRole('dialog').innerText()).includes('Leave without saving'));
  await p.getByRole('button', { name: 'Keep editing' }).click(); await p.waitForTimeout(300);
  ok('Keep editing keeps what was typed', (await p.getByLabel('Artist').inputValue()) === 'Someone Else');
  await p.locator('.sg-t').nth(2).click(); await p.waitForTimeout(400);
  ok('Opening another song asks too', (await p.getByRole('dialog').count()) === 1);
  await p.getByRole('button', { name: 'Discard' }).click(); await p.waitForTimeout(500);
  ok('Discard opens the other song', (await txt('.sg-bar h1')) === 'Bright Morning');
});
await section('new song', async () => {
  await open('as=editor', 390, 844);
  await vis('.v3-svcs-new').tap(); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Save' }).isDisabled();
  await p.getByLabel('Title').fill('Unfailing'); await p.waitForTimeout(200);
  ok('A title already in the library is pointed out', (await txt('.v3-note-warn')).includes('Already in the library'));
  await p.getByLabel('Title').fill('Brand New Song'); await p.getByLabel('BPM').fill('abc');
  await p.getByRole('button', { name: 'Save' }).tap(); await p.waitForTimeout(300);
  ok('A wrong BPM is caught before saving', (await p.locator('.v3-err').innerText()).includes('30 to 300'));
  await p.getByLabel('BPM').fill('100');
  await p.getByLabel('Words of Verse 1').focus();
  await p.evaluate(() => { const el = document.activeElement; const dt = new DataTransfer(); dt.setData('text', 'Verse 1\nLine a\nLine b\n\nChorus\nLine c\n\nBridge\nLine d'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await p.waitForTimeout(300);
  ok('A pasted song splits into its sections', (await p.locator('.sg-lyr').count()) === 3, await p.locator('.sg-lyr').count());
  await p.getByRole('button', { name: 'Save' }).tap(); await p.waitForTimeout(1500);
  ok('The new song opens, with its lyrics', (await txt('.sg-bar h1')) === 'Brand New Song' && (await txt('.sg-body')).includes('Line c'));
});
await section('combine and undo', async () => {
  await open('show=doubles');
  const before = await txt('.v3-top-sub');
  await p.locator('.sg-tbl .sg-grp-row button').nth(1).click(); await p.waitForTimeout(500);
  const d = p.getByRole('dialog');
  ok('Combine says first what will happen', /5 services move/.test(await d.innerText()) && (await d.innerText()).includes('Nothing is deleted'), (await d.innerText()).slice(-300));
  ok('The most sung song is kept by default', (await d.locator('[role=radio][aria-checked=true]').innerText()).includes('sung 17×'));
  await d.getByRole('button', { name: 'Combine' }).click(); await p.waitForTimeout(700);
  ok('Two songs fewer in the library', (await txt('.v3-top-sub')).startsWith('33 songs'), await txt('.v3-top-sub'));
  ok('The kept song has the moved services', (await txt('#sg-sung')) === 'Sung 22 times', await txt('#sg-sung'));
  ok('The toast offers Undo', (await p.locator('.v3-toast button').innerText()) === 'Undo');
  ok('Undo also stays on the song, in More and at the foot', (await txt('.sg-foot')).includes('Combined with 2 doubles'));
  await p.locator('.sg-more').click(); await p.waitForTimeout(200); await p.getByRole('menuitem', { name: 'Undo combine' }).click(); await p.waitForTimeout(600);
  ok('Undo puts songs and services back', (await txt('.v3-top-sub')) === before && (await txt('#sg-sung')) === 'Sung 17 times', await txt('#sg-sung'));
});
await section('archive and restore', async () => {
  await open('song=1002');
  await p.locator('.sg-more').click(); await p.getByRole('menuitem', { name: 'Archive' }).click(); await p.waitForTimeout(500);
  ok('Archived: out of the list, the song says so', (await p.locator('.sg-tbl').innerText()).includes('Anchor Deep') === false && (await txt('.sg-body .v3-note')).startsWith('Archived'));
  ok('Its services are still listed on it', (await txt('#sg-sung')) === 'Sung 3 times');
  await p.getByRole('button', { name: /^Archived/ }).click(); await p.waitForTimeout(400);
  ok('It is under Archived', (await p.locator('.sg-tbl').innerText()).includes('Anchor Deep'));
  await p.getByRole('button', { name: 'Restore' }).click(); await p.waitForTimeout(500);
  await p.getByRole('button', { name: /^Archived/ }).click(); await p.waitForTimeout(400);
  ok('Restore brings it back', (await p.locator('.sg-tbl').innerText()).includes('Anchor Deep') && (await p.getByRole('button', { name: 'Edit' }).count()) === 1);
});
await section('history', async () => {
  await open('as=reader&song=1001', 390, 844);
  ok('Sung is one closed line with the number', (await txt('#sg-sung')) === 'Sung 11 times' && (await p.locator('.sg-sung-b').getAttribute('aria-expanded')) === 'false' && (await p.locator('.sg-uses').count()) === 0, await txt('.sg-sung-b'));
  await p.locator('.sg-sung-b').tap(); await p.waitForTimeout(120);
  ok('The services are read only on opening, with a loading line', (await p.locator('#sg-sung-list .v3-mini').count()) === 1 && (await p.locator('.sg-uses').count()) === 0);
  await p.waitForTimeout(900);
  ok('Last sung: when, where, in which key', /Last SUN 6 Dec 2026 · MNL 9AM · Key A/.test(await txt('.sg-last')), await txt('.sg-last'));
  ok('Keys played are counted, the original marked', (await txt('.sg-keys')).includes('G ×4 (original)'));
  await p.getByRole('button', { name: /^BNE/ }).tap(); await p.waitForTimeout(300);
  ok('A campus filters the past services', (await p.locator('.sg-uses').last().locator('li').count()) === 4);
  await p.getByRole('button', { name: /^BNE/ }).tap(); await p.getByRole('button', { name: 'Show all 11' }).tap(); await p.waitForTimeout(300);
  ok('Show all lists every service', (await p.locator('.sg-uses').last().locator('li').count()) === 11);
  await p.locator('.sg-sung-b').tap(); await p.waitForTimeout(200);
  ok('It closes again', (await p.locator('.sg-uses').count()) === 0);
  await open('song=1001&state=countloading', 390, 844);
  ok('The song page does not wait for the number', (await txt('#sg-sung')) === 'Sung' && (await txt('.sg-body')).includes('Lyrics') && (await p.locator('.sg-sung-b .v3-spin').count()) === 1);
  await open('song=1001&state=songerror', 390, 844);
  ok('A failed list says so inside the line', (await p.locator('#sg-sung-list [role=alert]').count()) === 1 && (await txt('#sg-sung')) === 'Sung 11 times');
  await p.getByRole('button', { name: 'Try again' }).tap(); await p.waitForTimeout(900);
  ok('Try again loads the list', (await p.locator('.sg-uses').count()) >= 1);
  await open('song=1024', 390, 844);
  ok('A song never sung has no line to open', (await txt('#sg-sung')) === 'Not sung yet' && (await p.locator('.sg-sung-b').count()) === 0);
});
await section('add to a service', async () => {
  await open('as=editor&song=1003', 390, 844);
  await p.getByRole('button', { name: 'Add to service' }).tap(); await p.waitForTimeout(500);
  const d = p.getByRole('dialog');
  ok('An editor sees only services of their campus', !(await d.innerText()).includes('BNE') && (await d.locator('.sg-pick li').count()) === 5);
  await d.locator('.sg-pick button').nth(1).tap(); await p.waitForTimeout(400);
  ok('The first free song row is chosen', (await d.locator('[role=radio][aria-checked=true]').innerText()).includes('Song 2'));
  ok('The key field is the service key, starting on the original', (await d.getByLabel('Key for this service').locator('option').first().innerText()) === 'Original, A');
  await d.getByLabel('Key for this service').selectOption('G');
  await d.getByRole('button', { name: 'Add' }).tap(); await p.waitForTimeout(600);
  ok('Added: a toast with Undo', (await txt('.v3-toast')).includes('Added to MNL 11AM'));
  await p.locator('.sg-sung-b').tap(); await p.waitForTimeout(900);
  ok('The song lists the service under Coming, in the key chosen', (await txt('.sg-uses')).includes('MNL 11AM') && (await txt('.sg-uses')).includes('Key G'), await txt('.sg-uses'));
});
await section('filters', async () => {
  await open('', 390, 844);
  await p.getByRole('button', { name: 'Key' }).tap(); await p.getByRole('menuitemradio', { name: /^G/ }).tap(); await p.waitForTimeout(300);
  ok('Key filter: only songs in G, the chip says so', (await vis('.sg-row').count()) === 8 && (await p.locator('.sg-chip-on').innerText()).trim() === 'Original G', await vis('.sg-row').count());
  ok('The filter is in the address', new URL(p.url()).searchParams.get('key') === 'G');
  await p.goBack(); await p.waitForTimeout(400);
  ok('Back clears the filter', (await vis('.sg-row').count()) === 35);
  await open('state=offline&song=1001');
  ok('Offline: controls are off and say why', (await p.getByRole('button', { name: 'Edit' }).isDisabled()) && (await txt('.sg-reason')) === 'Songs need a connection.');
});
await section('failed and conflicting saves', async () => {
  await open('song=1002&edit=1&state=savefail', 390, 844);
  await p.getByLabel('BPM').fill('90'); await p.getByRole('button', { name: 'Save' }).tap(); await p.waitForTimeout(1300);
  ok('Not saved: says so, keeps what was typed, offers Try again', (await txt('.v3-note-bad')).startsWith('Not saved') && (await p.getByLabel('BPM').inputValue()) === '90' && (await p.getByRole('button', { name: 'Try again' }).count()) === 1);
  await p.getByRole('button', { name: 'Try again' }).tap(); await p.waitForTimeout(1500);
  ok('Try again saves', (await txt('.sg-facts')).includes('BPM 90'));
  await open('song=1002&edit=1&state=conflict', 390, 844);
  await p.getByLabel('Original key').selectOption('E'); await p.getByRole('button', { name: 'Save' }).tap(); await p.waitForTimeout(1300);
  ok('Changed by someone else: a choice between the two values', (await p.getByRole('radio').count()) === 2);
});
await fs.writeFile(new URL('../evidence/checks' + (process.env.ENGINE === 'webkit' ? '-webkit' : '') + '.json', import.meta.url), JSON.stringify({ engine: process.env.ENGINE || 'chromium', failed: checks.filter((c) => !c.pass).length, checks }, null, 1));
console.log(checks.filter((c) => !c.pass).length, 'failed of', checks.length);
await browser.close();
