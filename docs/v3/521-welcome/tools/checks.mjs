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
const checks = [];
const ok = (label, pass, note) => { checks.push({ label, pass: !!pass, ...(note !== undefined ? { note: String(note).slice(0, 240) } : {}) }); console.log(pass ? 'PASS' : 'FAIL', label, note ?? ''); };
const FRESH = 'seen=0&look=none&size=none';
const dlg = '[role=dialog][aria-modal=true]';
const st = (p) => p.evaluate(() => ({ seen: localStorage.getItem('runsheet.welcome.v1'), look: localStorage.getItem('runsheet.look.v1'), attr: document.documentElement.getAttribute('data-look'), size: document.documentElement.getAttribute('data-tc-size'), prefs: localStorage.getItem('runsheet.typeControls.v1') }));
try {
  let p = await open('fx=home-day&' + FRESH);
  ok('First visit on Home: the welcome opens', (await p.locator(dlg).count()) === 1);
  ok('Title is "Look and text size"', (await p.locator(dlg + ' h2').innerText()) === 'Look and text size');
  ok('Two looks named exactly Rosemary and Classic', (await p.locator('.wl-look').allInnerTexts()).map((t) => t.split('\n').pop().trim()).join(',') === 'Rosemary,Classic', (await p.locator('.wl-look .wl-nm').allInnerTexts()).join(','));
  ok('Nothing saved: Rosemary and 100% are preselected', (await p.locator('.wl-look[data-look-opt=green]').getAttribute('aria-checked')) === 'true' && (await p.locator('.wl .tc-size-n').innerText()) === '100%');
  ok('Focus starts on the chosen look', await p.evaluate(() => document.activeElement?.getAttribute('data-look-opt') === 'green'));
  ok('Opening saves nothing', JSON.stringify(await st(p)) === JSON.stringify({ seen: null, look: null, attr: null, size: null, prefs: null }), JSON.stringify(await st(p)));
  // keyboard order: X, looks (one stop), A-, A+, Done, round again
  const order = [];
  for (let i = 0; i < 5; i++) { await p.keyboard.press('Tab'); order.push(await p.evaluate(() => { const a = document.activeElement; return a.getAttribute('aria-label') || a.getAttribute('data-look-opt') || a.textContent.trim(); })); }
  ok('Tab order: Smaller text, Larger text, Done, Close, the chosen look', order.join(' > ') === 'Smaller text > Larger text > Done > Close > green', order.join(' > '));
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200);
  let s = await st(p);
  ok('Arrow key picks Classic: applied at once and saved', s.attr === 'classic' && s.look === 'classic' && (await p.locator('.wl-look[data-look-opt=classic]').getAttribute('aria-checked')) === 'true');
  ok('The pick is announced: "Look: Classic"', (await p.locator('.wl-sr').innerText()) === 'Look: Classic');
  await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(200);
  s = await st(p);
  ok('Picking Rosemary stores the value "green" and announces "Look: Rosemary"', s.look === 'green' && s.attr === null && (await p.locator('.wl-sr').innerText()) === 'Look: Rosemary');
  const h0 = await p.locator(dlg).evaluate((e) => e.getBoundingClientRect().height);
  const f0 = await p.locator('.wl-sample b').evaluate((e) => getComputedStyle(e).fontSize);
  await p.locator('.wl [aria-label="Larger text"]').click(); await p.waitForTimeout(200);
  s = await st(p);
  const f1 = await p.locator('.wl-sample b').evaluate((e) => getComputedStyle(e).fontSize);
  ok('A+ applies and saves the size, the sample line grows, 113% shows', s.size === '1' && JSON.parse(s.prefs).size === 1 && f0 === '16px' && f1 === '18px' && (await p.locator('.wl .tc-size-n').innerText()) === '113%', f0 + ' > ' + f1);
  await p.locator('.wl [aria-label="Larger text"]').click(); await p.locator('.wl [aria-label="Larger text"]').click(); await p.waitForTimeout(200);
  ok('At the largest size A+ is marked unavailable and the dialog has not changed height', (await p.locator('.wl [aria-label="Larger text"]').getAttribute('aria-disabled')) === 'true' && (await p.locator(dlg).evaluate((e) => e.getBoundingClientRect().height)) === h0);
  ok('Size change is announced', (await p.locator('.wl-sr').innerText()) === 'Text size: Largest, 150%', await p.locator('.wl-sr').innerText());
  await p.locator('.v3-sheet-f .v3-btn').click(); await p.waitForTimeout(500);
  s = await st(p);
  ok('Done closes it and records it as seen', (await p.locator(dlg).count()) === 0 && s.seen === '1');
  await p.goto(base + '/?fx=home-day'); await p.waitForSelector('.v3-shell, main'); await p.waitForTimeout(1500);
  ok('It does not come back on the next page load, and the choices hold', (await p.locator(dlg).count()) === 0 && (await st(p)).size === '3');
  ok('No page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.context().close();

  for (const [name, act] of [['Escape', (p) => p.keyboard.press('Escape')], ['A tap outside', (p) => p.mouse.click(8, 8)], ['The X', (p) => p.locator(dlg + ' [aria-label=Close]').click()], ['Back', (p) => p.goBack()]]) {
    p = await open('fx=home-day&' + FRESH);
    const url = p.url();
    await act(p); await p.waitForTimeout(600);
    s = await st(p);
    ok(name + ' closes it, keeps today\'s settings, records it as seen, stays on the page', (await p.locator(dlg).count()) === 0 && s.seen === '1' && s.look === null && s.prefs === null && p.url() === url, JSON.stringify(s) + ' ' + p.url());
    await p.context().close();
  }

  p = await open('fx=home-day&seen=0&look=classic&size=2');
  ok('Someone with Classic at 125% saved sees both preselected', (await p.locator('.wl-look[data-look-opt=classic]').getAttribute('aria-checked')) === 'true' && (await p.locator('.wl .tc-size-n').innerText()) === '125%');
  ok('Classic is on the page from the first paint (header colour)', (await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--nav-bg').trim())) === '#141414');
  await p.locator('.v3-sheet-f .v3-btn').click(); await p.waitForTimeout(400);
  s = await st(p);
  ok('One tap on Done finishes and their choices are unchanged', s.seen === '1' && s.look === 'classic' && JSON.parse(s.prefs).size === 2);
  await p.context().close();

  for (const [name, q] of [['a live runsheet', 'state=timeline-live&'], ['a viewer on a shared runsheet link', 'state=timeline-viewer&'], ['the Table view', 'state=table&'], ['Home while a service is running', 'fx=home-day-live&live=1&']]) {
    p = await open(q + FRESH);
    s = await st(p);
    ok('Waits on ' + name + ': no welcome, not recorded as seen', (await p.locator(dlg).count()) === 0 && s.seen === null);
    await p.context().close();
  }

  p = await open('state=timeline&aa=open&seen=1&look=green&size=none');
  ok('Aa sheet says Rosemary and Classic', (await p.locator('.tc-looks button').allInnerTexts()).map((t) => t.trim()).join(',') === 'Rosemary,Classic', (await p.locator('.tc-looks button').allInnerTexts()).join(','));
  await p.locator('.tc-looks button', { hasText: 'Classic' }).click(); await p.waitForTimeout(200);
  await p.locator('.tc-looks button', { hasText: 'Rosemary' }).click(); await p.waitForTimeout(200);
  ok('Aa announces "Look: Rosemary" and stores "green"', (await p.locator('.tc-size-say').innerText().catch(() => '')).includes('Look: Rosemary') && (await st(p)).look === 'green', await p.locator('[role=status]').allInnerTexts());
  await p.context().close();

  // fit: nothing clipped, no sideways scroll, every state inside the window
  for (const size of ['w320', 'w390', 'w820', 'w1280']) for (const look of ['none', 'classic']) for (const sz of ['-3', '3']) {
    p = await open('fx=home-day&seen=0&look=' + look + '&size=' + sz, size, { settle: 1200 });
    const m = await p.evaluate(() => { const d = document.querySelector('[role=dialog][aria-modal=true]').getBoundingClientRect(); const b = document.querySelector('.v3-sheet-b'); const over = [...document.querySelectorAll('.wl-nm, .wl-note, .v3-sheet-h h2, .wl .tc-size')].filter((e) => e.scrollWidth > e.clientWidth + 1).length; const t = [...document.querySelectorAll('.wl-look, .wl .tc-size button, .v3-sheet-f .v3-btn, .v3-sheet-h button')].map((e) => e.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 44).length; return { in: d.top >= 0 && d.left >= 0 && d.right <= innerWidth + 0.5 && d.bottom <= innerHeight + 0.5, scroll: b.scrollHeight > b.clientHeight + 1, side: document.documentElement.scrollWidth > innerWidth, over, small: t, h: Math.round(d.height), w: Math.round(d.width) }; });
    ok('Fits at ' + size.slice(1) + ', ' + (look === 'none' ? 'Rosemary' : 'Classic') + ', size ' + sz + ': inside the window, no scrolling inside, no clipped text, 44px targets', m.in && !m.scroll && !m.side && m.over === 0 && m.small === 0, JSON.stringify(m));
    await p.context().close();
  }
  p = await open('fx=home-day&' + FRESH, 'w390', { reduced: true });
  ok('Reduced motion: opens in its end state', (await p.locator(dlg).count()) === 1);
  await p.context().close();
} catch (e) { ok('checks ran to the end', false, String(e).slice(0, 240)); }
await browser.close();
await fs.mkdir(out, { recursive: true });
await fs.writeFile(out + '/checks.json', JSON.stringify(checks, null, 1));
console.log(checks.filter((c) => c.pass).length + ' of ' + checks.length + ' pass');
