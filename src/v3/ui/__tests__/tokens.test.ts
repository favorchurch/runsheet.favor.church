import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../../..');
const V3 = path.join(ROOT, 'src/v3');
const TOKENS_FILE = path.join(V3, 'styles/tokens.css');
const tokensCss = fs.readFileSync(TOKENS_FILE, 'utf8');
const v3Css = fs.readFileSync(path.join(V3, 'styles/v3.css'), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-var-requires -- tailwind.config.js is CommonJS
const tailwind = require(path.join(ROOT, 'tailwind.config.js'));

/** SPEC.md section 3, Gold Stamp revision 5. */
const SPEC_COLOURS: Record<string, string> = {
  bg: '#e8eee5',
  sunk: '#d8e2d4',
  surface: '#ffffff',
  ink: '#121411',
  muted: '#485347',
  rule: '#c6d1c1',
  'rule-2': '#8e9c88',
  accent: '#f45500',
  'accent-text': '#a53400',
  link: '#005f79',
  focus: '#005eb8',
  ok: '#24583f',
  warn: '#8a4b00',
  bad: '#a8261c',
  'ok-soft': '#d3e6da',
  'warn-soft': '#ffeacc',
  'bad-soft': '#fde3df',
  'nav-bg': '#18291f',
  'nav-ink': '#eef3ea',
  'nav-muted': '#a7b9a8',
  'nav-cur': '#284033',
  'focus-on-dark': '#9cc8ff',
};
const SPEC_TYPE = { xs: 12, s: 13, m: 15, b: 16, l: 18, xl: 22, '2xl': 28, '3xl': 36 };
const SPEC_SPACING = [4, 8, 12, 16, 24, 32, 48];

function cssVar(name: string): string | undefined {
  const match = tokensCss.match(new RegExp(`--${name.replace(/[-]/g, '\\-')}:\\s*([^;]+);`));
  return match?.[1].trim();
}

/** Absolute and font-relative lengths (viewport units and % are layout, not the size scale). */
const RAW_LENGTH = /(?<![\w-])-?\d*\.?\d+(?:px|r?em|ch|ex|pt|pc|cm|mm|in)\b/gi;

/**
 * Literal lengths in CSS outside @media preludes. 1px and 2px pass only as hairlines or optical
 * nudges: never as a type size and never inside calc(), where they would bend a scale token.
 */
function rawCssLengths(css: string): string[] {
  // Media and container query preludes cannot read variables, so their widths stay literal.
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(?:media|container)[^{]*/g, '');
  return [...body.matchAll(RAW_LENGTH)]
    .filter((match) => {
      if (!/^[12]px$/i.test(match[0])) return true;
      const index = match.index ?? 0;
      const declStart = Math.max(...[';', '{', '}'].map((ch) => body.lastIndexOf(ch, index))) + 1;
      const decl = body.slice(declStart, index);
      return /^\s*(?:font|line-height)\b/i.test(decl) || /calc\(/i.test(decl);
    })
    .map((match) => match[0]);
}

// SPEC 14.20 S3: the reordering count is hidden under 420 px, so 419px is a breakpoint too.
// SPEC line 418: phone landscape is 560 or less high, so 560px is one too.
// Issue 322 (Gold Stamped): under 380 px the View button shifts left to clear the text size controls.
// Issue 330 (Gold Stamped): the right column is 320 wide to 1439 and 400 from 1440.
// Issue 301 (Gold Stamped, r2 DESIGN.md): key roles show 5 columns from 760 and unfilled names from 820.
const BREAKPOINTS = ['379px', '599px', '600px', '899px', '900px', '1179px', '1180px', '500px', '419px', '560px', '719px', '1440px', '759px', '819px'];

/** Media queries cannot read variables, so every length in a query must be a SPEC section 4 width. */
function offScaleBreakpoints(css: string): string[] {
  return (css.match(/@media[^{]*/g) ?? [])
    .flatMap((query) => query.match(/\d*\.?\d+[a-z]+/gi) ?? [])
    .filter((len) => !BREAKPOINTS.includes(len));
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(full);
    return [full];
  });
}

/** Removes comments so prose such as "#1" in a comment is not read as a value. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('V3 tokens (SPEC section 3)', () => {
  it.each(Object.entries(SPEC_COLOURS))('--%s is %s in tokens.css and v3-%s in the Tailwind theme', (name, value) => {
    expect(cssVar(name)?.toLowerCase()).toBe(value);
    expect(tailwind.theme.extend.colors.v3[name]).toBe(`var(--${name})`);
  });

  it('defines the type scale, spacing and radii as variables and Tailwind keys', () => {
    for (const [key, px] of Object.entries(SPEC_TYPE)) {
      expect(cssVar(`t-${key}`)).toBe(`${px}px`);
      expect(tailwind.theme.extend.fontSize[`v3-${key}`]).toBe(`var(--t-${key})`);
    }
    SPEC_SPACING.forEach((px, index) => {
      expect(cssVar(`s${index + 1}`)).toBe(`${px}px`);
      expect(tailwind.theme.extend.spacing[`v3-${index + 1}`]).toBe(`var(--s${index + 1})`);
    });
    // Prose lengths are font-relative in the prototype, so they live here rather than as raw em/ch.
    expect(cssVar('brand-sub-gap')).toBe('2px');
    expect(v3Css).toMatch(/\.v3-brand-sub \{[^}]*margin-top: var\(--brand-sub-gap\);/);
    expect(stripComments(v3Css).match(/(?:^|[},])\s*\.v3-brand-sub\s*\{/g)).toHaveLength(1);
    expect(cssVar('measure')).toBe('62ch');
    expect(cssVar('prose-indent')).toBe('1.3em');
    expect(cssVar('prose-gap')).toBe('0.35em');
    expect(cssVar('r1')).toBe('6px');
    expect(cssVar('r2')).toBe('12px');
    expect(tailwind.theme.extend.borderRadius['v3-control']).toBe('var(--r1)');
    expect(tailwind.theme.extend.borderRadius['v3-surface']).toBe('var(--r2)');
    expect(tailwind.theme.extend.fontFamily['v3-display']).toBe('var(--f-display)');
    expect(tailwind.theme.extend.fontFamily['v3-ui']).toBe('var(--f-ui)');
  });

  it('sets the focus ring to 3px with a 2px offset and 44px touch targets', () => {
    expect(cssVar('ring')).toBe('3px');
    expect(cssVar('ring-offset')).toBe('2px');
    expect(cssVar('touch')).toBe('44px');
    expect(v3Css).toMatch(/:where\(\.v3\) :focus-visible \{\s*outline: var\(--ring\) solid var\(--focus\);\s*outline-offset: var\(--ring-offset\);/);
    expect(v3Css).toMatch(/\.v3-chrome :focus-visible \{\s*outline-color: var\(--focus-on-dark\);/);
    expect(v3Css).toMatch(/\.v3-btn \{[^}]*min-height: var\(--touch\);[^}]*min-width: var\(--touch\);/);
    expect(v3Css).toMatch(/\.v3-opt \{[^}]*min-height: var\(--touch\);/);
  });

  it('stops every animation and transition under reduced motion', () => {
    const block = v3Css.slice(v3Css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toContain('.v3 *::before');
    expect(block).toContain('animation: none !important;');
    expect(block).toContain('transition: none !important;');
  });

  it('uses Favorvetica only for page titles, date numerals and the brand wordmark', () => {
    const rules = stripComments(v3Css).match(/[^{}]+\{[^{}]*\}/g) ?? [];
    const displayRules = rules
      .filter((rule) => rule.includes('var(--f-display)'))
      .map((rule) => rule.slice(0, rule.indexOf('{')).trim());
    expect(displayRules.sort()).toEqual(['.v3-brand-word', '.v3-date-num', '.v3-page-title']);
    expect(v3Css).toMatch(/\.v3 \{[^}]*font-variant-numeric: tabular-nums;/);
  });
});

describe('raw length scan', () => {
  it('flags em, rem, ch and px spacing but allows hairlines, tokens, viewport units and breakpoints', () => {
    const sample = `.a { padding: 0 1.3em; margin-top: 0.35em; gap: 1rem; max-width: 62ch; top: -12px; left: 3EM; }
      .b { border: 1px solid; outline-width: 2px; width: 100vw; height: 92dvh; gap: var(--s2); }
      @media (min-width: 900px) { .c { flex: 1; } }`;
    expect(rawCssLengths(sample)).toEqual(['1.3em', '0.35em', '1rem', '62ch', '-12px', '3EM']);
  });

  it('rejects 1px and 2px as type sizes or inside calc() but keeps hairlines and nudges', () => {
    const sample = `.a { padding: calc(var(--s2) + 2px) var(--s3); font-size: calc(var(--t-xs) - 1px); }
      .b { font-size: 2px; top: calc(var(--row-min) + 1px); }
      .c { border-top: 1px solid; margin-top: 2px; gap: 2px; transform: translateY(1px); width: 1px; }`;
    expect(rawCssLengths(sample)).toEqual(['2px', '1px', '2px', '1px']);
  });

  it('flags breakpoints off the SPEC widths in any unit', () => {
    const sample = `@media (min-width: 900px) and (max-width: 1179px) {} @media (min-width: 56.25em) {}
      @media (max-width: 640px) {} @media (prefers-reduced-motion: reduce) {}`;
    expect(offScaleBreakpoints(sample)).toEqual(['56.25em', '640px']);
  });
});

describe('no raw values outside tokens.css', () => {
  const files = walk(V3).filter((file) => /\.(css|tsx?|jsx?)$/.test(file) && file !== TOKENS_FILE);

  it('finds V3 source to scan', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it.each(files.map((file) => [path.relative(ROOT, file)]))('%s has no raw colours or off-scale sizes', (rel) => {
    const source = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    expect(source.match(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi) ?? []).toEqual([]);
    expect(source.match(/\b(?:rgba?|hsla?|oklch)\(/gi) ?? []).toEqual([]);
    // Tailwind arbitrary values bypass the theme.
    expect(source.match(/-\[[^\]]*\d(?:px|rem|em)\]/g) ?? []).toEqual([]);
    if (rel.endsWith('.css')) {
      expect(offScaleBreakpoints(source)).toEqual([]);
      // Outside media queries only hairlines and nudges may be literal; every other length is a token.
      expect(rawCssLengths(source)).toEqual([]);
    } else {
      // Inline style strings in components must not carry lengths either.
      expect(source.match(/['"`][^'"`\n]*?\d(?:px|r?em|ch|ex|pt|pc|cm|mm|in)\b[^'"`\n]*['"`]/gi) ?? []).toEqual([]);
    }
    // --f-display is read only by the permitted rules in v3.css (and declared in tokens.css).
    if (!rel.endsWith('v3.css')) {
      expect(source).not.toMatch(/--f-display|font-v3-display/);
    }
  });
});

describe('brand assets', () => {
  const FONT_DIR = path.join(ROOT, 'public/fonts/favor');
  const LOGO_DIR = path.join(ROOT, 'public/v3/logo');

  it('ships Favor Sans 400/700 and Favorvetica Bold as OpenType files loaded by next/font/local', () => {
    const fonts = ['FavorSans.otf', 'FavorSans-Bold.otf', 'Favorvetica-Bold.otf'];
    expect(fs.readdirSync(FONT_DIR).sort()).toEqual([...fonts].sort());
    const fontsTs = fs.readFileSync(path.join(V3, 'styles/fonts.ts'), 'utf8');
    for (const font of fonts) {
      expect(fs.readFileSync(path.join(FONT_DIR, font)).subarray(0, 4).toString('latin1')).toBe('OTTO');
      expect(fontsTs).toContain(`public/fonts/favor/${font}`);
    }
    expect(fontsTs).toContain("from 'next/font/local'");
  });

  it('ships only the current logo set, without the superseded logos', () => {
    expect(fs.readdirSync(LOGO_DIR).sort()).toEqual(
      ['app-icon.svg', 'favicon.svg', 'rsvp-icon.svg', 'runsheet-icon-on-dark.svg', 'runsheet-icon.svg', 'runsheet-lockup.svg'].sort(),
    );
  });

  it('ships the sage diamond, orange right side and white page on the app icon and favicons', () => {
    const favicon = fs.readFileSync(path.join(ROOT, 'src/app/icon.svg'), 'utf8');
    for (const file of ['favicon.svg', 'app-icon.svg', 'runsheet-icon.svg']) {
      expect(favicon).toBe(fs.readFileSync(path.join(LOGO_DIR, file), 'utf8'));
    }
    expect(favicon).toContain('<rect width="320" height="320" rx="64" fill="#173C25"/>');
    expect(favicon).toContain('fill="#829B78"');
    // The orange sits straight to the right, so it shows on the upper right and the lower right edge.
    expect(favicon).toContain('transform="translate(10 0)" fill="#FC6C04"');
    // Opposite corners of the page have the same distance to the green edge, and the three lines are evenly spaced.
    expect(favicon).toContain('<path d="M119.5 87.5 H179.5 L199.5 107.5 V213.5 Q199.5 225.5 187.5 225.5 H119.5 Q107.5 225.5 107.5 213.5 V99.5 Q107.5 87.5 119.5 87.5 Z M125.5 113.5 h50.4 v16 h-50.4 Z M125.5 148.5 h56 v16 h-56 Z M125.5 183.5 h42 v16 h-42 Z" fill="#FFFFFF" fill-rule="evenodd"/>');

    const onDark = fs.readFileSync(path.join(LOGO_DIR, 'runsheet-icon-on-dark.svg'), 'utf8');
    expect(onDark).not.toContain('<rect');
    expect(onDark.match(/<path [^>]+>/g)).toEqual(favicon.match(/<path [^>]+>/g));

    const lockup = fs.readFileSync(path.join(LOGO_DIR, 'runsheet-lockup.svg'), 'utf8');
    expect(lockup.match(/<path [^>]+>/g)?.slice(0, 3)).toEqual(favicon.match(/<path [^>]+>/g));
  });

  it.each([
    ['src/app/apple-icon.png', 180],
    ['public/favicon.png', 512],
  ])('ships %s at %i px square', (file, size) => {
    const png = fs.readFileSync(path.join(ROOT, file));
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(size);
    expect(png.readUInt32BE(20)).toBe(size);
  });
});
