import fs from 'fs';
import path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const shellCss = stripComments(read('shell.css'));
const v3Css = fs.readFileSync(path.join(__dirname, '../../styles/v3.css'), 'utf8');

/** The body of the first @media block whose query contains `query`. */
function media(css: string, query: string): string {
  const start = css.indexOf(`@media (${query})`);
  expect(start).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error('unbalanced');
}

/** Declarations of the first rule whose selector list contains `selector` exactly. */
function rule(css: string, selector: string): string {
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectors.split(',').some((s) => s.trim() === selector)) return body;
  }
  throw new Error(`no rule for ${selector}`);
}

describe('shell CSS (SPEC sections 4 and 5)', () => {
  const narrow = media(shellCss, 'max-width: 899px');
  const wide = media(shellCss, 'min-width: 900px');

  it('shows the tab bar and hides the rail under 900, and the reverse at 900 and up', () => {
    expect(rule(narrow, '.v3 .v3-shell > .v3-rail')).toMatch(/display: none/);
    expect(rule(narrow, '.v3 .v3-tabbar')).toMatch(/position: fixed/);
    expect(rule(narrow, '.v3 .v3-tabbar')).toMatch(/height: calc\(var\(--tab-h\) \+ env\(safe-area-inset-bottom\)\)/);
    expect(rule(wide, '.v3 .v3-tabbar')).toMatch(/display: none/);
  });

  it('makes the page and service headers deep green with the on-dark focus ring under 900 only', () => {
    const chrome = rule(narrow, '.v3 .v3-svc-top');
    expect(chrome).toMatch(/--focus: var\(--focus-on-dark\)/);
    expect(chrome).toMatch(/--ink: var\(--nav-ink\)/);
    expect(narrow).toMatch(/\.v3 \.v3-top \{\s*max-width: none;\s*background: var\(--nav-bg\)/);
    expect(narrow).toMatch(/\.v3 \.v3-svc-top \{\s*background: var\(--nav-bg\)/);
    expect(narrow).toMatch(/:focus-visible \{\s*outline-color: var\(--focus-on-dark\)/);
    expect(wide).not.toMatch(/--nav-bg/);
    expect(rule(wide, '.v3 .v3-top-mark')).toMatch(/display: none/);
  });

  it('collapses the rail to the 72 token over 240ms and fades labels over 160ms on the product ease', () => {
    expect(rule(wide, '.v3 .v3-shell.v3-rail-min')).toMatch(/--rail: var\(--rail-min\)/);
    expect(v3Css).toMatch(/\.v3-shell \{[^}]*transition: grid-template-columns var\(--d-rail\) var\(--ease\)/);
    expect(rule(wide, '.v3 .v3-rail .v3-lbl')).toMatch(/transition: opacity var\(--d-base\) var\(--ease\)/);
    expect(rule(wide, '.v3 .v3-rail-min .v3-rail .v3-lbl')).toMatch(/opacity: 0/);
  });

  it('never changes horizontal padding of the rail or its tabs when collapsed, so icons do not move', () => {
    const collapsedRules = wide.match(/[^{}]*v3-rail-min[^{}]*\{[^}]*\}/g) ?? [];
    for (const block of collapsedRules) {
      if (/v3-me|v3-rail-tog|v3-count/.test(block.slice(0, block.indexOf('{')))) continue;
      expect(block).not.toMatch(/padding|margin/);
    }
  });

  it('folds the expand button into the logo: hidden at rest, shown on hover or keyboard focus', () => {
    expect(rule(wide, '.v3 .v3-rail-min .v3-rail .v3-rail-tog')).toMatch(/opacity: 0/);
    expect(wide).toMatch(/\.v3-rail-tog:focus-visible \{\s*opacity: 1;/);
    expect(wide).toMatch(/\.v3-brand-row:hover \.v3-rail-tog/);
    expect(wide).toMatch(/:has\(\.v3-rail-tog:focus-visible\) \.v3-brand-mark/);
  });

  it('sets Studio 2px under the wordmark in Favor Sans 400 at 15, in the muted nav colour', () => {
    const tokens = fs.readFileSync(path.join(__dirname, '../../styles/tokens.css'), 'utf8');
    expect(tokens).toMatch(/--t-m: 15px;/);
    expect(tokens).toMatch(/--t-xl: 22px;/);
    expect(tokens).toMatch(/--brand-sub-gap: 2px;/);
    expect(tokens).toMatch(/--s1: 4px;/);
    expect(tokens).toMatch(/--s5: 24px;/);
    const sub = rule(stripComments(v3Css), '.v3-brand-sub');
    expect(sub).toMatch(/display: block/);
    expect(sub).toMatch(/margin-top: var\(--brand-sub-gap\)/);
    expect(sub).toMatch(/font: 400 var\(--t-m\) \/ 1 var\(--f-ui\)/);
    expect(sub).toMatch(/color: var\(--nav-muted\)/);
    expect(rule(stripComments(v3Css), '.v3-brand-word')).toMatch(/font: 700 var\(--t-xl\) \/ 1 var\(--f-display\)/);
  });

  it('clips the hidden wordmark inside the 72 rail, so the brand row does not overflow it', () => {
    expect(rule(wide, '.v3 .v3-rail-min .v3-rail .v3-brand')).toMatch(/overflow: hidden/);
  });

  it('holds the wordmark 28px from the collapse button with a fixed gap, not space-between', () => {
    const row = rule(stripComments(v3Css), '.v3-brand-row');
    expect(row).toMatch(/justify-content: flex-start/);
    expect(row).toMatch(/gap: calc\(var\(--s5\) \+ var\(--s1\)\)/);
    expect(row).not.toMatch(/space-between/);
  });

  it('relies on the V3 reduced-motion rule to stop every transition, and keeps only the body fade', () => {
    expect(v3Css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*transition: none !important/);
    // The one exception is the 100 ms linear body fade (SPEC 14.3): !important appears nowhere else.
    const outside = shellCss.replace(media(shellCss, 'prefers-reduced-motion: reduce'), '');
    expect(outside).not.toMatch(/!important/);
    const reduced = media(shellCss, 'prefers-reduced-motion: reduce');
    expect(reduced).toMatch(/animation: v3-body-in 100ms linear !important/);
    expect(reduced).toMatch(/animation: v3-body-out 100ms linear forwards !important/);
  });
});
