import { test } from 'playwright/test';
import { R7_CHECK_COUNT } from './labels';
import { active, cell, durationText, open, recorder, rowCount, text, title } from './support';

/**
 * A port of every check in the design's R7/tools/checks.mjs (its 102 recorded results, evidence/checks.json) to Playwright
 * Test, against the fixture routes. Each check keeps its label and what it expects; labels.ts holds the labels and each
 * section asserts it recorded exactly those.
 *
 * What changed in the port, and only this:
 *  - Studio navigation (?state=Grid, ?state=Viewer) is the fixture routes /dev/v3/R7-grid and /dev/v3/R7-viewer.
 *  - Selectors follow the build's DOM: [data-cell] for data-at, data-selected / data-editing for data-active, v3-bk-* for the
 *    design's r3-, r5- and r7- classes (menu, strip, people picker, link chip and field, pin, grip, drop line), v3-wsbar-tools
 *    for the workspace bar's tool group and v3-wsbar-zoom for the zoom and Pin Activity pills.
 *  - The build's table rows are tr[data-row]: the campus-time line is a row of its own that the design's count included.
 *  - A Duration cell shows its value in an input, so its text is read from the input and the unit beside it.
 *  - Names come from the fixture plan, not the design's synthetic one: the song search finds 'Higher Than the Hills' where the
 *    design's found 'Even Here'. Layout, counts of roles and wording are what the checks assert, not names.
 */
const ctrlZ = 'Control+z';

test.describe('Bulk edit R7 checks (port of R7/tools/checks.mjs)', () => {
  test('names all 102 checks of the design', () => {
    test.expect(R7_CHECK_COUNT).toBe(102);
  });

  // ---- desktop: Excel rules
  test('desktop: Excel rules', async ({ browser }) => {
    const { check, assertComplete } = recorder('desktop-editing');
    const p = await open(browser, 'Grid');
    check('Idle: no formatting tools anywhere', (await p.locator('.tc-bar').count()) === 0);
    check('Idle: Undo and Redo sit in the workspace bar, disabled', (await p.locator('.v3-wsbar-tools button:disabled').count()) === 2);
    await p.click(cell(2, 3));
    check('First click selects only', (await active(p)) === '2:3:selected' && (await p.locator('.ProseMirror').count()) === 0);
    check('Selected: still no formatting tools', (await p.locator('.tc-bar').count()) === 0);
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('ArrowRight');
    check('Arrow keys move the selection', (await active(p)) === '3:4:selected');
    await p.keyboard.press('Tab');
    check('Tab moves right', (await active(p)) === '3:5:selected');
    await p.keyboard.press('Shift+Tab');
    await p.keyboard.press('Enter');
    check('Enter moves down', (await active(p)) === '4:4:selected');
    await p.keyboard.press('Shift+Enter');
    check('Shift+Enter moves up when not editing', (await active(p)) === '3:4:selected');
    await p.click(cell(2, 3));
    await p.keyboard.type(' X');
    await p.waitForSelector(cell(2, 3) + ' .ProseMirror');
    check('Typing opens the cell and appends', (await text(p, 2, 3)).replace(/\s+/g, ' ').includes('Hosts to stations. X'), await text(p, 2, 3));
    check('Editing rich text: format tools show in the workspace bar', (await p.locator('.v3-wsbar-tools .tc-bar').count()) === 1);
    await p.keyboard.press('Shift+Enter');
    await p.keyboard.type('line two');
    check('Shift+Enter adds a new line while editing', (await p.locator(cell(2, 3) + ' .ProseMirror').innerText()).includes('\n'));
    await p.keyboard.press('Escape');
    check('Escape closes and keeps the text', (await active(p)) === '2:3:selected' && (await text(p, 2, 3)).includes('line two'));
    check('Closed: format tools gone again', (await p.locator('.tc-bar').count()) === 0);
    await p.keyboard.press('F2');
    await p.waitForSelector(cell(2, 3) + ' .ProseMirror');
    check('F2 opens the cell', (await active(p)) === '2:3:editing');
    await p.keyboard.press('Enter');
    check('Enter while editing commits and moves down', (await active(p)) === '3:3:selected');
    await p.dblclick(cell(1, 3));
    await p.waitForSelector(cell(1, 3) + ' .ProseMirror');
    check('Double-click opens the cell', (await active(p)) === '1:3:editing');
    await p.keyboard.press('ControlOrMeta+a');
    await p.click('.v3-wsbar-tools [aria-label="Bold"]');
    check(
      'Bold applies and the cursor stays in the cell',
      (await p.locator(cell(1, 3) + ' .ProseMirror strong').count()) > 0 && (await p.evaluate(() => !!document.activeElement?.closest('.ProseMirror'))),
    );
    await p.click(cell(0, 3));
    await p.waitForTimeout(200);
    check('Clicking another cell while editing moves the editor there', (await active(p)) === '0:3:editing');
    await p.keyboard.press('Escape');
    // delete + table undo
    await p.click(cell(6, 3));
    await p.keyboard.press('Delete');
    check('Delete clears a selected cell', (await text(p, 6, 3)).trim() === '');
    await p.click('.v3-wsbar-tools [aria-label="Undo"]');
    check('Undo button restores it', (await text(p, 6, 3)).includes('Welcome and invite'));
    await p.click('.v3-wsbar-tools [aria-label="Redo"]');
    check('Redo clears it again', (await text(p, 6, 3)).trim() === '');
    await p.click(cell(8, 1));
    await p.keyboard.press(ctrlZ);
    check('Ctrl/Cmd+Z undoes a change two cells away', (await text(p, 6, 3)).includes('Welcome and invite'));
    // duration
    await p.dblclick(cell(3, 1));
    await p.keyboard.press('ControlOrMeta+a');
    await p.keyboard.type('3:17');
    await p.keyboard.press('Enter');
    check('Duration takes 3:17 and Enter moves down', (await durationText(p, 3)).includes('3:17') && (await active(p)) === '4:1:selected', await durationText(p, 3));
    await p.dblclick(cell(4, 1));
    await p.keyboard.press('ControlOrMeta+a');
    await p.keyboard.type('abc');
    await p.keyboard.press('Enter');
    check('Bad duration is refused with a message', (await p.locator('.v3-bk-problem').count()) === 1);
    await p.keyboard.press('ControlOrMeta+a');
    await p.keyboard.type('4');
    await p.keyboard.press('Escape');
    // rows
    await p.click(cell(2, 3), { button: 'right' });
    await p.waitForSelector('.v3-bk-menu');
    check("Right-click opens that row's actions", ((await p.locator('.v3-bk-menu').getAttribute('aria-label')) ?? '').endsWith('All Teams Prep, Doors Open'));
    check('Row menu has no close button', (await p.locator('.v3-bk-menu [aria-label="Close"]').count()) === 0);
    const before = await rowCount(p);
    await p.click('.v3-bk-menu >> text=Insert below');
    await p.waitForTimeout(200);
    check('Insert below adds a row and opens its title', (await rowCount(p)) === before + 1 && (await active(p)) === '3:0:editing');
    await p.keyboard.type('New item');
    await p.keyboard.press('Escape');
    await p.click(cell(3, 0), { button: 'right' });
    await p.click('.v3-bk-menu >> text=Delete row');
    await p.waitForSelector('.v3-sheet[role="dialog"]');
    await p.click('.v3-sheet[role="dialog"] >> button:has-text("Delete row")');
    // The question takes no keys back until its leaving picture is gone.
    await p.waitForFunction(() => !document.querySelector('[aria-modal="true"]'));
    await p.waitForTimeout(200);
    check('Delete asks first, then removes the row', (await rowCount(p)) === before);
    await p.keyboard.press(ctrlZ);
    await p.waitForTimeout(200);
    check('Deleted row comes back with undo', (await rowCount(p)) === before + 1);
    await p.click(cell(1, 0));
    await p.keyboard.press('Shift+F10');
    await p.waitForSelector('.v3-bk-menu');
    await p.click('.v3-bk-menu >> text=Move down');
    await p.waitForTimeout(200);
    check('Move down reorders', (await title(p, 2)) === 'All-In Huddle', await title(p, 2));
    check('No page errors (desktop editing)', p.errors.length === 0, p.errors);
    await p.context().close();
    assertComplete();
  });

  // ---- cell menu: cut, copy, paste, format
  test('cell menu: cut, copy, paste, format', async ({ browser }) => {
    const { check, assertComplete } = recorder('cell-menu');
    const p = await open(browser, 'Grid');
    const menuGone = () => p.waitForSelector('.v3-bk-menu', { state: 'detached' });
    await p.click(cell(2, 3), { button: 'right' });
    await p.waitForSelector('.v3-bk-menu');
    check(
      'Right-click on a text cell: Cut, Copy, Paste, then Format, then the row actions',
      (await p.locator('.v3-bk-menu .v3-bk-mstrip > button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label')).join())) === 'Cut,Copy,Paste' &&
        (await p.locator('.v3-bk-menu .tc-bar').count()) === 1 &&
        (await p.locator('.v3-bk-menu').innerText()).includes('Insert above'),
    );
    const clear = () =>
      p.evaluate(() => {
        const m = document.querySelector('.v3-bk-menu')!.getBoundingClientRect();
        const c = document.querySelector('[data-cell][data-selected]')!.getBoundingClientRect();
        return {
          hit: !(m.right <= c.left || m.left >= c.right || m.bottom <= c.top || m.top >= c.bottom),
          inside: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight,
          w: Math.round(m.width),
          h: Math.round(m.height),
        };
      });
    {
      const g = await clear();
      check('Menu is a compact float (under 240px wide) that does not cover its cell', !g.hit && g.inside && g.w <= 240, g);
      const st = await p.evaluate(() => {
        const el = document.querySelector('.v3-bk-mstrip')!;
        return {
          scrolls: el.scrollWidth > el.clientWidth + 20,
          rows: new Set([...el.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().top))).size,
          label: document.querySelector('.v3-bk-menu')!.getAttribute('aria-label') ?? '',
        };
      });
      check('Cut, Copy, Paste and the format tools are one row of icons that scrolls sideways', st.scrolls && st.rows === 1, st);
      check('Menu is named for the column and the activity', st.label.startsWith('Detail') && st.label.endsWith('All Teams Prep, Doors Open'), st.label);
    }
    for (const at of [
      [0, 3],
      [8, 5],
      [10, 3],
      [12, 0],
    ]) {
      await p.keyboard.press('Escape');
      await p.locator(cell(at[0], at[1])).scrollIntoViewIfNeeded();
      await p.click(cell(at[0], at[1]), { button: 'right' });
      await p.waitForSelector('.v3-bk-menu');
      await p.waitForTimeout(120);
      const g = await clear();
      check('Menu stays off cell ' + at.join(':') + ' and inside the window', !g.hit && g.inside, g);
    }
    await p.keyboard.press('Escape');
    await p.click(cell(2, 3), { button: 'right' });
    await p.waitForSelector('.v3-bk-menu');
    const whole = (await text(p, 2, 3)).trim();
    await p.click('.v3-bk-menu [aria-label="Bold"]');
    await p.waitForTimeout(200);
    check(
      'Format > Bold bolds the whole closed cell and the menu stays open',
      (await p.locator(cell(2, 3) + ' strong').allInnerTexts()).join(' ').replace(/\s+/g, ' ').trim() === whole.replace(/\s+/g, ' ') &&
        (await p.locator('.v3-bk-menu').count()) === 1,
      whole,
    );
    check('Format from the menu does not open the cell editor', (await p.locator(cell(2, 3) + ' .ProseMirror').count()) === 0);
    // The tool strip scrolls sideways and Text colour sits past its edge. Playwright's click scrolls it into view in the same
    // frame as the press, and that scroll event reaches the swatches as they open and closes them. A person scrolls the strip
    // first, so bring the button into view and let the scroll settle before pressing it.
    await p.locator('.v3-bk-menu [aria-label="Text colour"]').scrollIntoViewIfNeeded();
    await p.waitForTimeout(200);
    await p.click('.v3-bk-menu [aria-label="Text colour"]');
    // The swatches must come up with that one press.
    const opened = await p.waitForSelector('.tc-pop', { timeout: 1500 }).then(
      () => true,
      () => false,
    );
    if (!opened) {
      await p.click('.v3-bk-menu [aria-label="Text colour"]');
      await p.waitForSelector('.tc-pop');
    }
    {
      const fit = await p.evaluate(() => {
        const q = document.querySelector('.tc-pop')!.getBoundingClientRect();
        return q.left >= 0 && q.right <= innerWidth && q.bottom <= innerHeight && q.width > 50;
      });
      check('Text colour swatches open from the menu, inside the window', opened && fit, { openedOnFirstPress: opened, fit });
    }
    await p.click('.tc-pop [role="radio"] >> nth=2');
    await p.waitForTimeout(200);
    check('Choosing a colour colours the cell', (await p.locator(cell(2, 3) + ' [style*="color"]').count()) >= 1);
    await p.keyboard.press('Escape');
    await menuGone();
    await p.keyboard.press(ctrlZ);
    await p.waitForTimeout(200);
    check('One undo removes the menu formatting', (await p.locator(cell(2, 3) + ' strong').count()) === 0 && (await p.locator(cell(2, 3) + ' [style*="color"]').count()) === 0);
    await p.click(cell(2, 3), { button: 'right' });
    await p.click('.v3-bk-menu [aria-label="Copy"]');
    await menuGone();
    check('Copy closes the menu and marks the copied cell', (await p.locator(cell(2, 3) + '[data-copied]').count()) === 1);
    await p.click(cell(3, 3), { button: 'right' });
    await p.click('.v3-bk-menu [aria-label="Paste"]');
    await menuGone();
    await p.waitForTimeout(200);
    check('Paste replaces the target cell and clears the copy mark', (await text(p, 3, 3)).trim() === whole && (await p.locator('[data-copied]').count()) === 0, await text(p, 3, 3));
    await p.keyboard.press(ctrlZ);
    await p.waitForTimeout(200);
    check('Undo reverses the paste', (await text(p, 3, 3)).trim() !== whole);
    await p.click(cell(2, 3), { button: 'right' });
    await p.click('.v3-bk-menu [aria-label="Cut"]');
    await menuGone();
    await p.waitForTimeout(200);
    check('Cut empties the cell', (await text(p, 2, 3)).trim() === '');
    await p.click(cell(4, 4), { button: 'right' });
    await p.click('.v3-bk-menu [aria-label="Paste"]');
    await menuGone();
    await p.waitForTimeout(200);
    check('Cut text pastes into another text column', (await text(p, 4, 4)).trim() === whole, await text(p, 4, 4));
    await p.click(cell(1, 0));
    await p.keyboard.press('ControlOrMeta+c');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('ControlOrMeta+v');
    await p.waitForTimeout(200);
    check('Ctrl/Cmd+C then Ctrl/Cmd+V copies a title to the next row', (await title(p, 2)) === (await title(p, 1)) && (await title(p, 1)).length > 0, await title(p, 2));
    // A copy made here is a block: what does not fit stays as it was, and the note at the block says so.
    const note = async () => (await p.locator('.v3-bk-said').allTextContents()).join('');
    await p.keyboard.press('ArrowRight');
    const minutes = await durationText(p, 2);
    await p.keyboard.press('ControlOrMeta+v');
    await p.waitForTimeout(200);
    check('Pasting text that is not a duration is refused with a message', (await note()) === '1 duration was not a time. Left as it was.' && /\d/.test(minutes) && (await durationText(p, 2)) === minutes, await note());
    await p.keyboard.press('ArrowRight');
    const people = await text(p, 2, 2);
    await p.keyboard.press('ControlOrMeta+v');
    await p.waitForTimeout(200);
    check('Pasting text into People is refused with a message', (await note()) === '1 cell takes no paste. Left as it was.' && (await text(p, 2, 2)) === people, await note());
    await p.click(cell(2, 2), { button: 'right' });
    await p.waitForSelector('.v3-bk-menu');
    check('People cell menu has Cut, Copy, Paste and no Format', (await p.locator('.v3-bk-menu .v3-bk-mstrip > button').count()) === 3 && (await p.locator('.v3-bk-menu .tc-bar').count()) === 0);
    await p.keyboard.press('Escape');
    await menuGone();
    const who = (await text(p, 0, 2)).trim();
    await p.click(cell(0, 2));
    await p.keyboard.press('ControlOrMeta+c');
    await p.click(cell(2, 2));
    await p.keyboard.press('ControlOrMeta+v');
    await p.waitForTimeout(200);
    check('People copy from one People cell to another', (await text(p, 2, 2)).trim() === who && who !== 'None', who);
    await p.dblclick(cell(5, 3));
    await p.waitForSelector(cell(5, 3) + ' .ProseMirror');
    await p.click(cell(5, 3) + ' .ProseMirror', { button: 'right' });
    await p.waitForTimeout(200);
    check("Right-click inside an open cell leaves the browser's own text menu", (await p.locator('.v3-bk-menu').count()) === 0);
    await p.keyboard.press('Escape');
    await p.click(cell(1, 3));
    await p.keyboard.press('Shift+F10');
    await p.waitForSelector('.v3-bk-menu');
    check('Shift+F10 opens the same menu with focus on Cut', (await p.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Cut');
    check('No page errors (cell menu)', p.errors.length === 0, p.errors);
    await p.context().close();
    assertComplete();
  });

  // ---- drag, people, song, link
  test('people, song, link', async ({ browser }) => {
    const { check, assertComplete } = recorder('people-song-link');
    const p = await open(browser, 'Grid');
    // drag
    const h = (await p.locator(cell(0, 0) + ' .v3-bk-grip').boundingBox())!;
    const t3 = (await p.locator(cell(3, 0)).boundingBox())!;
    await p.mouse.move(h.x + 10, h.y + 10);
    await p.mouse.down();
    await p.mouse.move(h.x + 10, t3.y + 20, { steps: 8 });
    await p.waitForTimeout(150);
    {
      const d = await p.evaluate(() => {
        const rows = [...document.querySelectorAll('.v3-bk-grid tbody tr[data-row]')];
        return {
          moving: rows.findIndex((x) => x.hasAttribute('data-lifted')),
          after: rows.findIndex((x) => x.getAttribute('data-drop') === 'after'),
          before: rows.findIndex((x) => x.getAttribute('data-drop') === 'before'),
        };
      });
      check('Drag: a drop line shows under the row it will land after, the lifted row is marked', d.moving === 0 && d.after === 3 && d.before === -1, d);
    }
    await p.mouse.up();
    await p.waitForTimeout(200);
    check('Drag: the drop line clears on drop', (await p.locator('tr[data-drop], tr[data-lifted]').count()) === 0);
    check('Drag the grip to reorder', (await title(p, 3)) === 'Runsheet Huddle', [await title(p, 2), await title(p, 3)]);
    await p.keyboard.press(ctrlZ);
    await p.waitForTimeout(200);
    check('Undo puts the dragged row back', (await title(p, 0)) === 'Runsheet Huddle');
    await p.dblclick(cell(2, 2));
    await p.waitForSelector('.v3-bk-people');
    check('People cell opens the picker, one row per role', (await p.locator('.v3-bk-people .v3-bk-prole').count()) === 1);
    check('People picker has no Done, no close, no footer', (await p.locator('.v3-bk-people footer, .v3-bk-people header').count()) === 0 && !(await p.locator('.v3-bk-people').innerText()).includes('Done'));
    // The picker opens with its search up: the Add person button is there only once a search has closed.
    const add = p.locator('.v3-bk-people').getByRole('button', { name: 'Add person' });
    if (await add.count()) await add.click();
    await p.fill('.v3-bk-people input', 'Pa');
    await p.waitForTimeout(500);
    await p.keyboard.press('Enter');
    await p.waitForTimeout(200);
    check('Enter adds the top Rock match', (await text(p, 2, 2)).includes('Paolo Reyes'));
    await add.click();
    await p.fill('.v3-bk-people input', 'Zed Quill');
    await p.waitForTimeout(500);
    await p.click('.v3-bk-people >> text=as a guest');
    await p.waitForTimeout(200);
    check('Add as guest', (await text(p, 2, 2)).includes('Zed Quill (guest)'));
    await p.click('.v3-bk-people .v3-chip:first-child .v3-bk-guest');
    check('Guest switch on a chip', (await text(p, 2, 2)).includes('Paolo Reyes (guest)'));
    await p.click('.v3-bk-people [aria-label="Remove Zed Quill"]');
    check('Remove a chip', !(await text(p, 2, 2)).includes('Zed'));
    await p.mouse.click(1000, 500);
    await p.waitForTimeout(200);
    check('Clicking outside closes the picker', (await p.locator('.v3-bk-people').count()) === 0);
    await p.click(cell(2, 0), { button: 'right' });
    await p.click('.v3-bk-menu >> text=Add song');
    await p.waitForSelector('.v3-bk-song-pop input');
    await p.fill('.v3-bk-song-pop input', 'High');
    await p.waitForTimeout(500);
    await p.keyboard.press('Enter');
    await p.waitForTimeout(200);
    check('Song search adds a song to the activity', (await text(p, 2, 0)).includes('Higher Than the Hills'), await text(p, 2, 0));
    await p.dblclick(cell(2, 3));
    await p.waitForSelector(cell(2, 3) + ' .ProseMirror');
    await p.click('.v3-wsbar-tools [aria-label="Attach link"]');
    await p.fill('.v3-bk-url', 'not a link');
    await p.keyboard.press('Enter');
    check('Bad link is refused', (await p.locator('.v3-bk-problem').count()) === 1);
    await p.fill('.v3-bk-url', 'https://docs.example.org/cue-sheet');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(200);
    check('Link shows as a chip', (await p.locator(cell(2, 3) + ' a.v3-bk-chip').innerText()).includes('docs.example.org'));
    await p.keyboard.press('Escape');
    await p.click(cell(0, 1));
    const [popup] = await Promise.all([p.context().waitForEvent('page', { timeout: 4000 }).catch(() => null), p.click(cell(2, 3) + ' a.v3-bk-chip')]);
    check('Link chip opens a new tab and does not open the cell', !!popup && (await active(p)) !== '2:3:editing');
    check('No page errors (people, song, link)', p.errors.length === 0, p.errors);
    await p.context().close();
    assertComplete();
  });

  // ---- history + zoom
  test('history and zoom', async ({ browser }) => {
    const { check, assertComplete } = recorder('history-zoom');
    const p = await open(browser, 'Grid');
    const url0 = p.url();
    await p.dblclick(cell(2, 3));
    await p.waitForSelector(cell(2, 3) + ' .ProseMirror');
    await p.goBack();
    await p.waitForTimeout(300);
    check('Back closes the open cell and stays on Bulk edit', (await p.locator('.ProseMirror').count()) === 0 && p.url() === url0 && (await p.locator('.v3-bk-grid').count()) === 1);
    // One wheel event moves the scale by at most a capped step in the build, so a long pinch is a run of events.
    const zoomBy = async (dy: number, events = 1) => {
      await p.mouse.move(800, 400);
      await p.keyboard.down('Control');
      for (let i = 0; i < events; i++) await p.mouse.wheel(0, dy);
      await p.keyboard.up('Control');
      await p.waitForTimeout(200);
    };
    const z = () =>
      p.evaluate(() => {
        const t = document.querySelector('.v3-bk-grid') as HTMLElement;
        const th = t.querySelector('tbody th')!;
        return {
          zoom: Number(t.style.zoom || 1),
          pos: getComputedStyle(th).position,
          head: getComputedStyle(t.querySelector('thead th')!).position,
          chip: document.querySelector('.v3-wsbar-zoom[aria-label^="Zoom"]')?.textContent ?? null,
          nav: document.querySelector('.v3-ws-top')!.getBoundingClientRect().height,
        };
      });
    const z0 = await z();
    check('100%: Activity pinned, pin toggle shows as on, no zoom chip', z0.pos === 'sticky' && z0.chip === null && (await p.locator('thead .v3-bk-pin[aria-pressed="true"]').count()) === 1);
    await zoomBy(40);
    const z1 = await z();
    check('Pinch out: table scales, chip shows, Activity and header stay pinned', z1.zoom < 1 && !!z1.chip && z1.pos === 'sticky' && z1.head === 'sticky', z1);
    check('Header and nav are not scaled', z1.nav === z0.nav);
    await zoomBy(400, 30);
    const zmin = await z();
    check(
      'Pinch out stops at whole-table fit',
      zmin.zoom > 0.3 &&
        (await p.evaluate(() => {
          const w = document.querySelector('.v3-bk-wrap') as HTMLElement;
          return w.scrollWidth <= w.clientWidth + 2;
        })),
      zmin,
    );
    await zoomBy(-2000, 30);
    const zmax = await z();
    check('Pinch in stops at 200%', Math.abs(zmax.zoom - 2) < 0.001 && zmax.chip === '200%', zmax);
    const edge = () =>
      p.evaluate(() => {
        const w = document.querySelector('.v3-bk-wrap') as HTMLElement;
        // Issue 520: the header and Key roles start the scroll, so the headings are read once they have stuck.
        w.scrollTop += Math.max(0, document.querySelector('.v3-bk-grid')!.getBoundingClientRect().top - w.getBoundingClientRect().top + 100);
        w.scrollLeft = 500;
        const bar = document.querySelector('.v3-bk-top')!.getBoundingClientRect();
        const a = document.querySelector('.v3-bk-grid tbody th')!.getBoundingClientRect();
        const b = w.getBoundingClientRect();
        const h = document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect();
        const pb = document.querySelector('.v3-bk-pin')!.getBoundingClientRect();
        return {
          cell: Math.round(a.left - b.left),
          head: Math.round(h.left - b.left),
          barTop: Math.round(bar.top - b.top),
          headTop: Math.round(h.top - bar.bottom),
          pin: [Math.round(pb.width), Math.round(pb.height)],
          pinIn: pb.left >= b.left && pb.right <= b.right,
        };
      });
    const e1 = await edge();
    check('200%: Activity stays pinned when the table scrolls sideways', e1.cell === 0 && e1.head === 0, e1);
    check('200%: the pin toggle keeps its 100% size', e1.pin[0] >= 40 && e1.pin[0] <= 48 && e1.pinIn, e1);
    await p.click('.v3-bk-pin');
    await p.waitForTimeout(200);
    const e2 = await edge();
    check('Pin off: Activity scrolls away with the table, header row stays on top', e2.cell < -100 && e2.barTop === 0 && e2.headTop === 0 && (await p.locator('.v3-bk-pin[aria-pressed="false"]').count()) === 1, e2);
    const repin = p.locator('.v3-wsbar-zoom', { hasText: 'Pin Activity' });
    check('Pin off and Activity out of view: a Pin Activity pill shows beside the zoom pill', (await repin.count()) === 1);
    await repin.click();
    await p.waitForTimeout(200);
    check('The pill pins Activity again and goes away', (await edge()).cell === 0 && (await repin.count()) === 0);
    await p.click('.v3-bk-pin');
    await p.evaluate(() => {
      (document.querySelector('.v3-bk-wrap') as HTMLElement).scrollLeft = 0;
    });
    await p.waitForTimeout(150);
    check('Pin off but Activity in view: no pill', (await repin.count()) === 0);
    await p.click('.v3-bk-pin');
    await p.waitForTimeout(200);
    const e3 = await edge();
    check('Pin on again: Activity is pinned again', e3.cell === 0, e3);
    await p.click('.v3-wsbar-zoom[aria-label^="Zoom"]');
    const zr = await z();
    check('Tapping the chip resets to 100%, Activity still pinned', zr.zoom === 1 && zr.chip === null && zr.pos === 'sticky');
    await p.click('.v3-bk-pin');
    await p.waitForTimeout(150);
    check('The pin toggle also works at 100%', (await z()).pos !== 'sticky');
    await p.click('.v3-bk-pin');
    await p.context().close();
    assertComplete();
  });

  // ---- viewer
  test('viewer', async ({ browser }) => {
    const { check, assertComplete } = recorder('viewer');
    const p = await open(browser, 'Viewer');
    await p.click('.v3-bk-grid tbody td:nth-child(4)');
    await p.keyboard.type('x');
    check('Viewer: nothing opens, no tools, no undo', (await p.locator('.ProseMirror, .tc-bar, .v3-wsbar-tools button').count()) === 0);
    await p.mouse.move(800, 400);
    await p.keyboard.down('Control');
    await p.mouse.wheel(0, 60);
    await p.keyboard.up('Control');
    await p.waitForTimeout(200);
    check('Viewer can zoom and gets the reset chip', (await p.locator('.v3-wsbar-zoom[aria-label^="Zoom"]').count()) === 1);
    check('Viewer has the pin toggle too', (await p.locator('thead .v3-bk-pin').count()) === 1);
    await p.click('.v3-bk-grid tbody td:nth-child(4)', { button: 'right' }).catch(() => {});
    check('Viewer gets no row actions', (await p.locator('.v3-bk-menu').count()) === 0);
    await p.context().close();
    assertComplete();
  });

  // ---- phone
  test('phone', async ({ browser }) => {
    const { check, assertComplete } = recorder('phone');
    const p = await open(browser, 'Grid', 390, 844, true);
    await p.tap(cell(2, 3)).catch(async () => {
      await p.tap(cell(2, 1));
    });
    await p.tap(cell(1, 1));
    const tapped = await active(p);
    const barsAfterTap = await p.locator('.tc-bar, .v3-cb').count();
    check('Phone: tap selects, no tools, no cell bar', tapped === '1:1:selected' && barsAfterTap === 0, { tapped, barsAfterTap });
    // The table brings the tapped cell into view a few frames after the tap; a scroll sent before that is undone by it.
    await p.waitForTimeout(300);
    await p.evaluate(() => (document.querySelector('.v3-bk-wrap') as HTMLElement).scrollTo({ left: 200 }));
    await p.waitForTimeout(200);
    {
      const bb = (await p.locator(cell(1, 3)).boundingBox())!;
      await p.touchscreen.tap(bb.x + 30, bb.y + 15);
      await p.waitForTimeout(80);
      await p.touchscreen.tap(bb.x + 30, bb.y + 15);
    }
    await p.waitForSelector(cell(1, 3) + ' .ProseMirror');
    check('Phone: double-tap opens the cell with tools in the header and Prev/Next/Done at the bottom', (await p.locator('.v3-ws-top .v3-wsbar-tools .tc-bar').count()) === 1 && (await p.locator('.v3-cb').count()) === 1);
    const reach = await p.evaluate(() => {
      const el = document.querySelector('.v3-wsbar-tools') as HTMLElement;
      el.scrollLeft = el.scrollWidth;
      const b = el.querySelector('[aria-label="Attach link"]')!.getBoundingClientRect();
      return b.right <= innerWidth && b.left >= 0;
    });
    check('Phone: the tool strip scrolls to its last tool', reach);
    const hb = await p.evaluate(() => document.querySelector('.v3-ws-top')!.getBoundingClientRect().height);
    await p.locator('.v3-cb >> text=Done').tap();
    await p.waitForTimeout(200);
    const ha = await p.evaluate(() => document.querySelector('.v3-ws-top')!.getBoundingClientRect().height);
    check('Phone: opening and closing a cell does not change the header height', hb === ha, { hb, ha });
    {
      const pb = (await p.locator('.v3-bk-pin').boundingBox())!;
      check('Phone: the pin toggle is a 44px target in the Activity header', pb.width >= 44 && pb.height >= 40, pb);
    }
    // long press
    const b = (await p.locator(cell(2, 3)).boundingBox())!;
    await p.evaluate(
      ([x, y]) => {
        const el = document.querySelector('[data-cell="2:3"]')!;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y }));
      },
      [b.x + 20, b.y + 20],
    );
    await p.waitForSelector('.v3-bk-menu', { timeout: 2000 });
    check('Phone: press and hold opens the row actions sheet', (await p.locator('.v3-bk-menu').count()) === 1);
    check(
      'Phone: the menu has Cut, Copy, Paste and Format',
      (await p.locator('.v3-bk-menu .v3-bk-mstrip > button').evaluateAll((btn) => btn.map((x) => x.getAttribute('aria-label')).join())) === 'Cut,Copy,Paste' && (await p.locator('.v3-bk-menu .tc-bar').count()) === 1,
    );
    {
      const g = await p.evaluate(() => {
        const m = document.querySelector('.v3-bk-menu')!.getBoundingClientRect();
        const c = document.querySelector('[data-cell][data-selected]')!.getBoundingClientRect();
        const el = document.querySelector('.v3-bk-mstrip') as HTMLElement;
        el.scrollLeft = el.scrollWidth;
        const last = el.querySelector('[aria-label="Clear formatting"]')!.getBoundingClientRect();
        return {
          hit: !(m.right <= c.left || m.left >= c.right || m.bottom <= c.top || m.top >= c.bottom),
          inside: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight,
          w: Math.round(m.width),
          last: last.right <= m.right && last.left >= m.left,
        };
      });
      check('Phone: the menu floats (not a bottom sheet), does not cover the cell, and its icon row scrolls to the last tool', !g.hit && g.inside && g.w <= 240 && g.last, g);
      await p.evaluate(() => {
        (document.querySelector('.v3-bk-mstrip') as HTMLElement).scrollLeft = 0;
      });
    }
    await p.locator('.v3-bk-menu [aria-label="Bold"]').tap();
    await p.waitForTimeout(200);
    check('Phone: Format in the menu bolds the whole cell and does not open the keyboard', (await p.locator(cell(2, 3) + ' strong').count()) >= 1 && !(await p.evaluate(() => !!(document.activeElement as HTMLElement | null)?.isContentEditable)));
    check('No page errors (phone)', p.errors.length === 0, p.errors);
    await p.context().close();
    assertComplete();
  });
});
