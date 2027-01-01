import fs from 'fs';
import path from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import RootLayout from '@/app/layout';
import { THEME_COLOR, THEME_COLORS } from '@/lib/theme-color';
import { fixtureRegistry } from '@/v3/fixtures/registry';

jest.mock('../../../app/globals.css', () => ({}), { virtual: true });

const ROOT = path.resolve(__dirname, '../../../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const tokensCss = read('src/v3/styles/tokens.css');

/** The declarations of every top-level rule whose selector is exactly `selector`, merged. */
function declarations(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  let at = tokensCss.indexOf(`${selector} {`);
  expect(at).toBeGreaterThanOrEqual(0);
  while (at >= 0) {
    const body = tokensCss.slice(tokensCss.indexOf('{', at) + 1, tokensCss.indexOf('\n}', at)).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) found[match[1]] = match[2].trim();
    at = tokensCss.indexOf(`\n${selector} {`, at + 1);
    if (at >= 0) at += 1;
  }
  return found;
}

const green = declarations(':root');
const classic = declarations("html[data-look='classic']");
const lookIn = (look: 'green' | 'classic') => (name: string) => (look === 'classic' ? classic[name] ?? green[name] : green[name]);

/** DESIGN.md B2 (Gold Stamp R2). */
const B2: Record<string, string> = {
  '--bg': '#fcfcfb',
  '--sunk': '#eeeeec',
  '--surface': '#ffffff',
  '--ink': '#111111',
  '--muted': '#4a4a48',
  '--rule': '#d8d8d5',
  '--rule-2': '#8c8c88',
  '--nav-bg': '#141414',
  '--nav-ink': '#f4f4f2',
  '--nav-muted': '#b2b2ae',
  '--nav-cur': '#2c2c2b',
  '--link': '#111111',
  '--cmp-lab-bg': '#f4f4f2',
  '--home-tint': '#eeeeec',
  '--home-go-bg': '#f4f4f2',
};

describe('Classic look tokens (issue 302, B4)', () => {
  it.each(Object.entries(B2))('sets %s to %s', (name, value) => {
    expect(classic[name]).toBe(value);
  });

  it('overrides only colour and shadow tokens that Green defines, and no size, type or spacing token', () => {
    for (const [name, value] of Object.entries(classic)) {
      expect(green[name]).toBeDefined();
      expect(value).toMatch(/^(#[0-9a-f]{6}|rgba\(|0 \d+px \d+px rgba\(|var\(--)/);
      expect(name).not.toMatch(/^--(t|s\d|r\d|tc|ws|row|cmp-(?!len-ink|lab-bg|row-bg)|touch|cell|ring|ic|av|z)/);
    }
  });

  it('keeps the orange accent, status colours, compare highlight and focus ring of Green (B5)', () => {
    const kept = ['--accent', '--accent-text', '--accent-soft', '--ok', '--warn', '--bad', '--ok-soft', '--warn-soft', '--bad-soft', '--focus', '--focus-on-dark', '--cmp-hl', '--cmp-hl-rule', '--warn-on-dark', '--bad-on-dark', '--link-on-dark'];
    for (const name of kept) {
      expect(classic[name]).toBeUndefined();
      expect(green[name]).toBeDefined();
    }
  });

  it('keeps the Green values the stamped scheme gives (nothing in the :root block was edited)', () => {
    expect(green['--bg']).toBe('#e8eee5');
    expect(green['--ink']).toBe('#121411');
    expect(green['--nav-bg']).toBe('#18291f');
    expect(green['--link']).toBe('#005f79');
  });

  it('has white activity rows in Compare in Rosemary only: Classic keeps its ground and its label strip', () => {
    expect(green['--cmp-row-bg']).toBe('var(--surface)');
    expect(green['--cmp-lab-bg']).toBe('var(--surface)');
    expect(classic['--cmp-row-bg']).toBe('var(--bg)');
    expect(classic['--cmp-lab-bg']).toBe('#f4f4f2');
  });

  it('keeps the stamped ground of the Songs table head in both looks, apart from the Compare labels (issue 669)', () => {
    expect(green['--sg-head-bg']).toBe('#f1f5ef');
    expect(classic['--sg-head-bg']).toBe('#f4f4f2');
    expect(read('src/v3/songs/library.css')).toMatch(/\.sg-tbl thead th \{[^}]*background: var\(--sg-head-bg\);/);
  });

  it('is the last colour rule for those tokens, so it wins over :root by order and specificity', () => {
    expect(tokensCss.indexOf("html[data-look='classic'] {")).toBeGreaterThan(tokensCss.indexOf(':root {'));
    expect(tokensCss.match(/data-look='classic'\] \{/g)).toHaveLength(1);
  });

  it('keeps teal on the three controls styled as links without an underline (B6)', () => {
    expect(tokensCss).toMatch(/html\[data-look='classic'\] \.v3 :is\(\.v3-lr-past, \.v3-lr-fill, \.pv-today\) \{\s*--link: var\(--link-bare\);/);
    expect(green['--link-bare']).toBe(green['--link']);
  });
});

/** WCAG 2.x relative luminance contrast. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('Classic contrast (B7): the 10 text and background pairs of the stamped checks.json, at WCAG AA', () => {
  const c = lookIn('classic');
  // [label, text, background, minimum]: 4.5 for text, 3 for a control edge (WCAG 1.4.11).
  const PAIRS: [string, string, string, number][] = [
    ['muted on ground', '--muted', '--bg', 4.5],
    ['muted on sunk', '--muted', '--sunk', 4.5],
    ['ink on ground', '--ink', '--bg', 4.5],
    ['nav muted on nav', '--nav-muted', '--nav-bg', 4.5],
    ['nav ink on current', '--nav-ink', '--nav-cur', 4.5],
    ['warn on white', '--warn', '--surface', 4.5],
    ['warn on ground', '--warn', '--bg', 4.5],
    ['accent text on ground', '--accent-text', '--bg', 4.5],
    ['ok on sunk', '--ok', '--sunk', 4.5],
    ['control edge (rule-2) on white', '--rule-2', '--surface', 3],
  ];

  it('checks ten pairs', () => {
    expect(PAIRS).toHaveLength(10);
  });

  it.each(PAIRS)('%s', (_label, text, background, minimum) => {
    expect(contrast(c(text), c(background))).toBeGreaterThanOrEqual(minimum);
  });

  it('also holds for links (ink) on the ground and on white', () => {
    expect(contrast(c('--link'), c('--bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c('--link'), c('--surface'))).toBeGreaterThanOrEqual(4.5);
  });

  it('measures what it claims: the Green pair for muted on the Classic ground would not be the same colour', () => {
    expect(c('--muted')).not.toBe(green['--muted']);
    expect(contrast('#ffffff', '#fcfcfb')).toBeLessThan(1.1);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
  });
});

describe('browser bar colour follows the look (B8)', () => {
  const layoutHead = () => {
    const html = renderToStaticMarkup(createElement(RootLayout, null, 'page'));
    return html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
  };

  it('keeps the layout theme-color tag and adds the boot script that sets the saved look before paint', () => {
    const head = layoutHead();
    expect(head).toContain(`<meta name="theme-color" content="${THEME_COLOR}"/>`);
    expect(head).toContain('<script>');
    expect(head).toContain("localStorage.getItem('runsheet.look.v1')");
    expect(head.indexOf('<script>')).toBeGreaterThan(head.indexOf('theme-color'));
  });

  it("passes the boot Green's colour and Classic's header colour, which is --nav-bg under Classic", () => {
    const head = layoutHead();
    expect(head).toContain(`"green":"${THEME_COLOR}"`);
    expect(head).toContain(`"classic":"${classic['--nav-bg']}"`);
    // global-error renders its own document, so it carries the same boot and the same colour.
    const globalError = read('src/app/global-error.tsx');
    expect(THEME_COLORS.classic).toBe(classic['--nav-bg']);
    expect(THEME_COLORS.green).toBe(THEME_COLOR);
    expect(globalError).toContain('lookBoot(THEME_COLORS)');
  });

  it('reads both browser bar colours from the shared mapping, with no colour literal or local constant of its own', () => {
    for (const rel of ['src/app/layout.tsx', 'src/app/global-error.tsx']) {
      const source = read(rel);
      expect(source).toMatch(/from '@\/lib\/theme-color'/);
      expect(source).toMatch(/lookBoot\(THEME_COLORS\)/);
      expect(source).not.toMatch(/#[0-9a-f]{6}\b/i);
      expect(source).not.toMatch(/CLASSIC_THEME_COLOR\s*=/);
    }
  });
});

describe('Classic fixtures (R2 captures)', () => {
  it('registers the eight R302 renders for /dev/v3/[render]', () => {
    for (const id of [
      'R302-green-aa-sheet',
      'R302-classic-aa-sheet-with-the-look-row-timeline',
      'R302-classic-home',
      'R302-classic-services-list',
      'R302-classic-roster',
      'R302-classic-roster-leader-team-grid',
      'R302-classic-sign-in',
      'R302-classic-timeline',
    ]) {
      expect(fixtureRegistry[id]).toBeDefined();
    }
  });
});
