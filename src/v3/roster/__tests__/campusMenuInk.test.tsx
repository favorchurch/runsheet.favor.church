/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { CampusMenu } from '@/v3/ui/campus-menu';

/*
 * D3 (Rico 2026-12-18): on phone the Roster page bar is deep green (shell.css under 900), and the
 * open campus menu is a white popover inside it. Roster does not load services.css, so the menu's
 * own sheet must give the options the ground ink back. jsdom neither inherits, substitutes var()
 * nor applies @media, so the test unwraps the phone block itself and cascades the real sheets in
 * source order (the rules involved do not compete on specificity), resolving the colour the way a
 * browser does.
 */
const read = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');

/** The rules of every `@media (max-width: 899px)` block, unwrapped when `phone`, dropped otherwise. */
function forWidth(css: string, phone: boolean): string {
  let out = '';
  let i = 0;
  for (;;) {
    const at = css.indexOf('@media', i);
    if (at < 0) return out + css.slice(i);
    const open = css.indexOf('{', at);
    let depth = 1;
    let j = open + 1;
    for (; depth; j++) depth += css[j] === '{' ? 1 : css[j] === '}' ? -1 : 0;
    const isPhone = /max-width:\s*899px/.test(css.slice(at, open));
    out += css.slice(i, at) + (phone && isPhone ? css.slice(open + 1, j - 1) : '');
    i = j;
  }
}

/** The last value the page's style rules declare for `prop` on `el`, in source order. */
function declared(el: Element, prop: string): string {
  let value = '';
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSStyleRule)) continue;
      let hit = false;
      try {
        hit = el.matches(rule.selectorText);
      } catch {
        // a selector jsdom cannot evaluate (e.g. :has) never matches these elements
      }
      const v = hit ? rule.style.getPropertyValue(prop).trim() : '';
      if (v) value = v;
    }
  }
  return value;
}

/** A property's used value: the declared one, or the parent's for inherited ones, with var() substituted. */
function resolve(el: Element | null, prop: string): string {
  if (!el) return '';
  const own = declared(el, prop);
  if (!own) return resolve(el.parentElement, prop);
  return own.replace(/var\((--[\w-]+)\)/g, (_, name: string) => resolve(el, name));
}

function loadSheets(phone: boolean) {
  const sheets = ['src/v3/styles/tokens.css', 'src/v3/styles/v3.css', 'src/v3/shell/shell.css', 'src/v3/ui/campus-menu/campus-menu.css'];
  document.head.innerHTML = '';
  for (const s of sheets) {
    const style = document.createElement('style');
    style.textContent = forWidth(read(s), phone);
    document.head.appendChild(style);
  }
}

const ink = () => {
  const tokens = read('src/v3/styles/tokens.css');
  const value = (name: string) => tokens.match(new RegExp(`${name}:\\s*([^;]+);`))![1].trim();
  return { ground: value('--ink'), nav: value('--nav-ink') };
};

async function openMenuInPageBar() {
  render(
    <div className="v3">
      <header className="v3-top">
        <CampusMenu campuses={['MNL', 'BNE']} value="MNL" onChange={() => undefined} names={{ MNL: 'Manila', BNE: 'Brisbane' }} />
      </header>
    </div>,
  );
  await act(async () => screen.getByRole('button', { name: 'Campus: Manila' }).click());
  return screen.getAllByRole('menuitemradio');
}

describe('campus menu inside the page bar (D3)', () => {
  it('shows its options in the ground ink on phone, not the bar ink, without services.css', async () => {
    loadSheets(true);
    const options = await openMenuInPageBar();
    const header = document.querySelector('header.v3-top')!;
    // The bar itself is deep green with light ink on phone: the reason the popover needs the reset.
    expect(resolve(header, 'color')).toBe(ink().nav);
    expect(options.map((o) => o.closest('.v3-top'))).toEqual([header, header]);
    for (const option of options) expect(resolve(option, 'color')).toBe(ink().ground);
    expect(resolve(options[0].closest('.v3-pop'), 'color')).toBe(ink().ground);
  });

  it('keeps the ground ink on desktop, where the bar is not dark', async () => {
    loadSheets(false);
    const options = await openMenuInPageBar();
    for (const option of options) expect(resolve(option, 'color')).toBe(ink().ground);
  });
});
