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

describe('profile photo over initials (SPEC section 5)', () => {
  const v3Plain = v3Css.replace(/\/\*[\s\S]*?\*\//g, '');

  it('fills the avatar circle inside its border, out of the layout, and hides until it loads', () => {
    expect(rule(v3Plain, '.v3-photo')).toMatch(/position: absolute/);
    expect(rule(v3Plain, '.v3-photo')).toMatch(/object-fit: cover/);
    expect(rule(v3Plain, '.v3-photo')).toMatch(/border-radius: 50%/);
    expect(rule(v3Plain, '.v3-photo[data-state=\'pending\']')).toMatch(/opacity: 0/);
    expect(rule(v3Plain, '.v3-photo-host')).toMatch(/position: relative/);
  });
});

describe('shell CSS (SPEC sections 4 and 5)', () => {
  const narrow = media(shellCss, 'max-width: 899px');
  const wide = media(shellCss, 'min-width: 900px');

  it('shows the tab bar and hides the rail under 900, and the reverse at 900 and up', () => {
    expect(rule(narrow, '.v3 .v3-shell > .v3-rail')).toMatch(/display: none/);
    expect(rule(narrow, '.v3 .v3-tabbar')).toMatch(/position: fixed/);
    expect(rule(narrow, '.v3 .v3-tabbar')).toMatch(/height: calc\(var\(--tab-h\) \+ env\(safe-area-inset-bottom\)\)/);
    expect(rule(wide, '.v3 .v3-tabbar')).toMatch(/display: none/);
    // Three destinations: Songs is in the Account window (issue 766).
    expect(rule(narrow, '.v3 .v3-tabbar')).toMatch(/grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
    expect(rule(narrow, '.v3 .v3-tabbar .v3-mark')).toMatch(/width: calc\(100% \/ 3\)/);
  });

  it('makes the page header deep green under 900 only, and the service header at every width, with the on-dark focus ring', () => {
    // Outside every width query (issue 670).
    const service = shellCss.replace(narrow, '').replace(wide, '');
    for (const chrome of [rule(narrow, '.v3 .v3-top'), rule(service, '.v3 .v3-svc-top')]) {
      expect(chrome).toMatch(/--focus: var\(--focus-on-dark\)/);
      expect(chrome).toMatch(/--ink: var\(--nav-ink\)/);
    }
    expect(rule(service, '.v3 .v3-svc-top')).toMatch(/background: var\(--nav-bg\)/);
    expect(service).toMatch(/\.v3 \.v3-svc-top :focus-visible \{\s*outline-color: var\(--focus-on-dark\)/);
    expect(narrow).toMatch(/\.v3 \.v3-top \{\s*max-width: none;\s*background: var\(--nav-bg\)/);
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

describe('contextual Runsheet tab, R2 geometry (issue 267)', () => {
  const tokens = fs.readFileSync(path.join(__dirname, '../../styles/tokens.css'), 'utf8');
  const px = (name: string) => Number(new RegExp(`--${name}:\\s*(\\d+)px;`).exec(tokens)?.[1]);
  /** Evaluates a calc() made of tokens, numbers and * + - to pixels. */
  const evaluate = (expression: string) =>
    Function(`return ${expression.replace(/calc/g, '').replace(/var\(--([\w-]+)\)/g, (_, name) => String(px(name)))}`)() as number;
  // The reduced-motion block has its own .v3-tab-live rule first, so find the one that sizes the tile.
  const tile = /\.v3 \.v3-tab-live \{([^}]*--live-tile-w[^}]*)\}/.exec(shellCss)?.[1] ?? '';
  const declared = (name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(tile)?.[1] ?? '';

  it('draws a 92 by 50 tile with a 17 radius, inset 10 from the column, from tokens', () => {
    expect(evaluate(declared('live-tile-w'))).toBe(92);
    expect(evaluate(declared('live-tile-h'))).toBe(50);
    expect(evaluate(declared('live-tile-r'))).toBe(17);
    expect(evaluate(declared('live-tile-gap'))).toBe(10);
    const tileRule = rule(shellCss, ".v3 .v3-tab-live[aria-current='page']::after");
    expect(tileRule).toMatch(/width: min\(var\(--live-tile-w\), calc\(100% - var\(--live-tile-gap\)\)\)/);
    expect(tileRule).toMatch(/height: var\(--live-tile-h\)/);
    expect(tileRule).toMatch(/border-radius: var\(--live-tile-r\)/);
    expect(tileRule).toMatch(/background: var\(--accent-soft\)/);
  });

  it('uses the existing soft orange and orange ink tokens, #ffe2d2 and #a53400', () => {
    expect(tokens).toMatch(/--accent-soft: #ffe2d2;/);
    expect(tokens).toMatch(/--accent-text: #a53400;/);
    const current = rule(shellCss, ".v3 .v3-chrome .v3-tab.v3-tab-live[aria-current='page']");
    expect(current).toMatch(/background: transparent/);
    expect(current).toMatch(/color: var\(--accent-text\)/);
    expect(current).toMatch(/--live-signal: var\(--accent-text\)/);
    expect(current).toMatch(/--live-halo: var\(--accent-soft\)/);
  });

  it('removes the old flat tint and the Live Runsheet label wrapping', () => {
    expect(shellCss).not.toMatch(/\.v3-tab\.v3-tab-live \{[^}]*background: var\(--accent-soft\)/);
    expect(shellCss).not.toMatch(/v3-tab-live \.v3-lbl/);
    expect(shellCss).not.toMatch(/data-live-tab/);
  });

  it('makes a steady 8px dot with a 2px halo, no animation, and a 1.8 selected stroke', () => {
    const dot = rule(shellCss, '.v3 .v3-live-dot');
    expect(dot).toMatch(/width: var\(--s2\)/);
    expect(dot).toMatch(/height: var\(--s2\)/);
    expect(dot).toMatch(/box-shadow: 0 0 0 2px var\(--live-halo\)/);
    expect(dot).not.toMatch(/animation/);
    expect(px('s2')).toBe(8);
    expect(rule(shellCss, ".v3 .v3-tab-live[aria-current='page'] .v3-ic-l")).toMatch(/stroke-width: 1\.8/);
  });

  it('compresses the fill to 96% over 120ms on press, and removes the transition under reduced motion', () => {
    expect(tile).toMatch(/--live-press: 120ms/);
    expect(rule(shellCss, ".v3 .v3-tab-live[aria-current='page']::after")).toMatch(/transition: transform var\(--live-press\) var\(--ease\)/);
    expect(rule(shellCss, ".v3 .v3-tab-live[aria-current='page']:active::after")).toMatch(/scale\(0\.96\)/);
    expect(rule(media(shellCss, 'prefers-reduced-motion: reduce'), '.v3 .v3-tab-live')).toMatch(/--live-press: 0ms/);
    expect(rule(shellCss, ".v3 [data-motion='reduced'] .v3-tab-live")).toMatch(/--live-press: 0ms/);
  });

  it('gives the bar four columns with a quarter mark when the tab is there, under 900', () => {
    const narrowTab = media(shellCss.slice(shellCss.indexOf('--live-tile-w')), 'max-width: 899px');
    expect(rule(narrowTab, '.v3 .v3-tabbar[data-runsheet-tab]')).toMatch(/grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
    expect(rule(narrowTab, '.v3 .v3-tabbar[data-runsheet-tab] .v3-mark')).toMatch(/width: calc\(100% \/ 4\)/);
  });

  it('sets the Songs row like the Connect AI row beside it, and shows it at every width (issue 766)', () => {
    const row = rule(shellCss, '.v3 .v3-acct-songs');
    expect(row).toMatch(/min-height: var\(--touch\)/);
    expect(row).toMatch(/padding: 0 var\(--s3\)/);
    expect(row).toMatch(/font-size: var\(--t-b\)/);
    expect(row).toMatch(/border-radius: var\(--r1\)/);
    expect(row).toMatch(/margin-bottom: var\(--s3\)/);
    expect(shellCss).not.toMatch(/v3-acct-songs[^}]*display: none/);
  });

  it('fills the 44 high rail row with a 14 radius, expanded or collapsed, from 900', () => {
    const railTab = media(shellCss.slice(shellCss.indexOf('--live-tile-w')), 'min-width: 900px');
    const fill = rule(railTab, ".v3 .v3-rail .v3-tab-live[aria-current='page']::after");
    expect(fill).toMatch(/width: 100%/);
    expect(fill).toMatch(/height: 100%/);
    expect(evaluate(fill.match(/border-radius: ([^;]+);/)![1])).toBe(14);
    expect(px('touch')).toBe(44);
  });

  it('holds collapsed rail tabs to the 48 wide column with the label out of flow, so the tile is 48 by 44', () => {
    const railTab = media(shellCss.slice(shellCss.indexOf('--live-tile-w')), 'min-width: 900px');
    expect(rule(railTab, '.v3 .v3-rail-min .v3-rail .v3-nav')).toMatch(/grid-template-columns: minmax\(0, 1fr\)/);
    const tab = rule(railTab, '.v3 .v3-rail-min .v3-rail .v3-tab');
    expect(tab).toMatch(/min-width: 0/);
    expect(tab).toMatch(/width: 100%/);
    // Hidden visually only: out of flow, never display: none, so the name stays for screen readers.
    const label = rule(railTab, '.v3 .v3-rail-min .v3-rail .v3-tab .v3-lbl');
    expect(label).toMatch(/position: absolute/);
    expect(label).not.toMatch(/display: none|visibility: hidden/);
    expect(px('rail-min') - 2 * px('s3')).toBe(48);
  });
});
