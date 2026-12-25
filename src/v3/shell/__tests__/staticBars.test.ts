import fs from 'fs';
import path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, rel), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const shellCss = stripComments(read('../shell.css'));
const tokens = read('../../styles/tokens.css');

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

const token = (name: string): number => Number(new RegExp(`--${name}:\\s*(\\d+)px;`).exec(tokens)?.[1]);
/** Evaluates `calc(var(--a) + var(--b) + ...)` from the tokens. */
function sum(expression: string): number {
  return [...expression.matchAll(/var\(--([\w-]+)\)/g)].reduce((total, [, name]) => total + token(name), 0);
}
const declared = (name: string) => new RegExp(`--${name}:\\s*calc\\(([^;]+)\\);`).exec(shellCss)?.[1] ?? '';

const narrow = media(shellCss, 'max-width: 899px');
const wide = media(shellCss, 'min-width: 900px');

describe('static bars (SPEC 14.20 S1, 14.21 T1)', () => {
  it('fixes the page bar at 104 under 900 and 115 from 900, and the tab bar at 60', () => {
    expect(sum(declared('page-bar-h'))).toBe(104);
    expect(sum(declared('page-bar-h-wide'))).toBe(115);
    // Only additions of scale tokens, so the sum above is the height.
    expect(declared('page-bar-h')).toBe('var(--row-min) + var(--cell)');
    expect(declared('page-bar-h-wide')).toBe('var(--row-min) + var(--s7) + var(--mark)');
    expect(token('tab-h')).toBe(60);
    expect(rule(shellCss, '.v3')).toMatch(/--bar-h: var\(--page-bar-h\)/);
    expect(rule(wide, '.v3')).toMatch(/--bar-h: var\(--page-bar-h-wide\)/);
    expect(rule(shellCss, '.v3 .v3-top')).toMatch(/height: var\(--bar-h\)/);
  });

  it('makes the bar one row, 77, under 900 when the page has no sub line, for the bar and the offline strip alike', () => {
    // The title row, its padding above and below, and the 1px rule (a quarter of --s1: no raw lengths in calc).
    expect(declared('page-bar-h-row')).toBe('var(--touch) + var(--s4) * 2 + var(--s1) * 0.25');
    expect(token('touch') + token('s4') * 2 + token('s1') * 0.25).toBe(77);
    // The row and the padding in the sum are the bar's own.
    expect(rule(shellCss, '.v3 .v3-top-row')).toMatch(/min-height: var\(--touch\)/);
    expect(narrow).toMatch(/\.v3 \.v3-top \{[^}]*padding: var\(--s4\) max\([^;]*\) var\(--s4\);/);
    const short = [...shellCss.matchAll(/([^{}]+)\{([^{}]*--bar-h: var\(--page-bar-h-row\)[^{}]*)\}/g)];
    expect(short).toHaveLength(1);
    expect(short[0][1].split(',\n').map((s) => s.trim())).toEqual([
      '.v3 .v3-top:not(:has(> .v3-top-sub))',
      '.v3 .v3-main:has(> .v3-top):not(:has(> .v3-top > .v3-top-sub))',
    ]);
    expect(short[0][2].trim()).toBe('--bar-h: var(--page-bar-h-row);');
    expect(narrow).toContain('--page-bar-h-row');
    expect(wide).not.toContain('--page-bar-h-row');
  });

  it('keeps the page bar at the top at every width, with its text on one line', () => {
    const bar = rule(shellCss, '.v3 .v3-top');
    expect(bar).toMatch(/position: sticky/);
    expect(bar).toMatch(/top: 0/);
    expect(rule(shellCss, '.v3 .v3-top-sub')).toMatch(/white-space: nowrap/);
    expect(rule(shellCss, '.v3 .v3-top .v3-page-title')).toMatch(/white-space: nowrap/);
    // No other rule for the bar takes the stickiness away.
    for (const [, selectors, body] of shellCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/\.v3-top(?![\w-])/.test(selectors)) expect(body).not.toMatch(/position: (static|relative|absolute)/);
    }
  });

  it('makes the bar a 1px ruled title block on the page ground from 900, and deep green under it', () => {
    const bar = rule(wide, '.v3 .v3-top');
    expect(bar).toMatch(/background: var\(--bg\)/);
    expect(bar).toMatch(/border-bottom: 1px solid var\(--rule\)/);
    expect(bar).toMatch(/max-width: none/);
    expect(narrow).toMatch(/\.v3 \.v3-top \{\s*max-width: none;\s*background: var\(--nav-bg\)/);
  });

  it('seats the offline strip under the page bar and sticks it there under 900 only', () => {
    expect(rule(narrow, '.v3 .v3-main:has(> .v3-offline-strip)')).toMatch(/flex-direction: column/);
    expect(rule(narrow, '.v3 .v3-main:has(> .v3-offline-strip) > .v3-top')).toMatch(/order: -2/);
    const strip = rule(narrow, '.v3 .v3-main:has(> .v3-offline-strip) > .v3-offline-strip');
    expect(strip).toMatch(/order: -1/);
    expect(strip).toMatch(/position: sticky/);
    expect(strip).toMatch(/top: var\(--bar-h\)/);
    // From 900 the strip keeps its place above the title and scrolls away: no rule moves or sticks it.
    expect(wide).not.toMatch(/v3-offline-strip/);
  });

  it('animates only the mark in the bars, on spatial-fast, and never a colour', () => {
    const mark = rule(shellCss, '.v3 .v3-mark');
    expect(mark).toMatch(/transition: transform var\(--m-spatial-fast-d\) var\(--m-spatial-fast\)/);
    expect(rule(narrow, '.v3 .v3-tabbar .v3-mark')).toMatch(/transform: translateX\(calc\(var\(--i\) \* 100%\)\)/);
    expect(rule(shellCss, '.v3 .v3-nav .v3-mark')).toMatch(/transform: translateY\(calc\(var\(--i\)/);
    expect(shellCss).toMatch(/\.v3 \.v3-tab\[aria-current='page'\]::before \{\s*content: none;/);
    for (const [, declaration] of shellCss.matchAll(/transition:\s*([^;]+);/g)) {
      expect(declaration).not.toMatch(/background|color|border/);
    }
    for (const [, declaration] of shellCss.matchAll(/transition:\s*([^;]+);/g)) {
      expect(declaration).toMatch(/^(transform|opacity|padding)\b|^\s*opacity/);
    }
  });
});

describe('page fade through (SPEC 14.3 C2)', () => {
  it('fades the old body out in 90 ms and the new one in over 200 ms from 70 ms', () => {
    const vars = rule(shellCss, '.v3');
    expect(vars).toMatch(/--nav-out: 90ms/);
    expect(vars).toMatch(/--nav-in: 200ms/);
    expect(vars).toMatch(/--nav-in-delay: 70ms/);
    expect(rule(shellCss, '.v3 .v3-main > [data-fade]')).toMatch(
      /animation: v3-body-in var\(--nav-in\) var\(--m-effects\) var\(--nav-in-delay\) backwards/,
    );
    const leaving = [...shellCss.matchAll(/([^{}]*\[data-leaving\][^{}]*)\{([^{}]*)\}/g)].filter(([, selectors]) => !selectors.includes('@media'));
    expect(leaving.length).toBeGreaterThan(0);
    expect(leaving[0][2]).toMatch(/animation: v3-body-out var\(--nav-out\) var\(--m-effects-fast\) forwards/);
  });

  it('moves nothing sideways: the keyframes change opacity and nothing else', () => {
    const frames = [...shellCss.matchAll(/@keyframes v3-body-(?:in|out) \{([\s\S]*?\n)\}/g)].map((m) => m[1]);
    expect(frames).toHaveLength(2);
    for (const body of frames) {
      expect([...body.matchAll(/([\w-]+):/g)].map((m) => m[1]).filter((p) => p !== 'from' && p !== 'to')).toEqual(['opacity']);
    }
  });

  it('leaves the bars out of the fade: the page bar, the workspace bar and the offline strip', () => {
    const BODY = '.v3 .v3-main[data-leaving] > :not(header, .v3-offline-strip, .v3-ws, .v3-off-ws, .v3-off-page, .v3-update)';
    const UNDER_WORKSPACE = '.v3 .v3-main[data-leaving] > .v3-ws > :not(header, .v3-bk)';
    const WRAPPED = '.v3 .v3-main[data-leaving] > [data-motion] > .v3-ws > :not(header, .v3-bk, .v3-wsbar, .v3-ws-reading)';
    // A service page: the offline wrapper around the motion wrapper (#442).
    const OFFLINE =
      ".v3 .v3-main[data-leaving] > .v3-off-ws > [data-motion] > .v3-ws > :not(header, .v3-bk, .v3-wsbar, .v3-ws-reading, .v3-scrim, .v3-sheet, .v3-toast, .v3-pop, [role='dialog'], [role='alertdialog'], [inert])";
    // The saved offline copy, whose own wrapper is looked through, around a workspace or the list (#449).
    const OFFLINE_LIST = ".v3 .v3-main[data-leaving] > .v3-off-page > :not(header, [role='status'], .v3-off-ws)";
    const OFFLINE_COPY = OFFLINE.replace('> .v3-off-ws', '> .v3-off-page > .v3-off-ws');
    // The Table view's header is inside the grid's frame (issue 520), so the frame is left and its parts are named.
    const TABLE = ['.v3-bk-lead > :not(header)', '.v3-bk-top', '.v3-bk-grid', '.v3-bk-shade', '.v3-bk-foot'].map((part) => `.v3 .v3-main[data-leaving] ${part}`);
    // Once in the main block and once in the reduced-motion block, each with every selector.
    const reduced = media(shellCss, 'prefers-reduced-motion: reduce');
    for (const css of [shellCss.replace(reduced, ''), reduced]) {
      const leaving = [...css.matchAll(/([^{}]+)\{([^{}]*animation: v3-body-out[^{}]*)\}/g)];
      expect(leaving).toHaveLength(1);
      expect(leaving[0][1].split(',\n').map((s) => s.trim())).toEqual([BODY, UNDER_WORKSPACE, WRAPPED, OFFLINE, OFFLINE_LIST, OFFLINE_COPY, ...TABLE]);
    }
    // No rule that fades anything leaves with a wildcard, which would take the bars along.
    for (const [, selectors] of shellCss.matchAll(/([^{}]+)\{[^{}]*animation:[^{}]*\}/g)) {
      expect(selectors).not.toMatch(/>\s*\*/);
    }
    expect(shellCss).not.toMatch(/\.v3-top[^{]*\{[^}]*animation/);
  });

  it('turns the reduced fade into 100 ms and starts it with no delay when the account asks for reduced motion', () => {
    expect(shellCss).toMatch(/\[data-motion='reduced'\] \.v3 \{\s*--nav-out: 100ms;\s*--nav-in: 100ms;\s*--nav-in-delay: 0ms;/);
  });
});
