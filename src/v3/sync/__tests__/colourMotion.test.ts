import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../../..');

/** Folders scanned, relative to the repo root. Data, not logic: every V3 stylesheet and component, shared ones included. */
const SCANNED_PATHS = ['src/v3'];

/** Colour properties (SPEC 14.20 S2). `all` animates them too. */
const COLOUR_PROPERTY =
  /^(?:(?:[a-z-]+-)?color|background|background-image|border(?:-(?:top|right|bottom|left))?|outline|text-decoration|box-shadow|text-shadow|fill|stroke|all)$/;

/** Any transition or animation declaration: rules that must stay static carry none. */
const MOTION_DECLARATION = /(?<![\w-])(?:transition|animation)(?:-[\w-]+)?\s*:/;

const TIME = /^-?\d*\.?\d+m?s$/;
const EASING_KEYWORDS = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end']);

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Replaces each innermost (...) group with a marker, so commas and spaces inside functions do not split a value. */
function flattenFunctions(value: string): string {
  let flat = value;
  while (/\([^()]*\)/.test(flat)) flat = flat.replace(/\([^()]*\)/g, '§');
  return flat;
}

/** Properties a transition shorthand animates. A segment that names no property animates `all`. */
function shorthandProperties(value: string): string[] {
  return flattenFunctions(value.replace(/!important/g, ''))
    .split(',')
    .flatMap((segment) => {
      const tokens = segment.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 0 || tokens.includes('none')) return [];
      const names = tokens.filter((token) => !TIME.test(token) && !EASING_KEYWORDS.has(token) && !token.includes('§'));
      return [names[0] ?? 'all'];
    });
}

function transitionProperties(css: string): string[] {
  return [...css.matchAll(/(?<![\w-])transition(-property)?\s*:([^;{}]*)/g)].flatMap(([, longhand, value]) =>
    longhand
      ? value
          .replace(/!important/g, '')
          .split(',')
          .map((name) => name.trim())
          .filter((name) => name && name !== 'none')
      : shorthandProperties(value),
  );
}

/** Index of the brace that closes the block opened at `open`. */
function blockBody(css: string, open: number): string {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  return css.slice(open + 1);
}

function keyframeDeclarations(css: string): { name: string; property: string }[] {
  return [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)].flatMap((match) => {
    const body = blockBody(css, (match.index ?? 0) + match[0].length - 1);
    return [...body.matchAll(/([a-z-]+)\s*:[^;{}]*/g)].map(([, property]) => ({ name: match[1], property }));
  });
}

/** Colour the stylesheet animates through a transition or a keyframe. */
function colourMotion(source: string): string[] {
  const css = stripComments(source);
  return [
    ...transitionProperties(css)
      .filter((property) => COLOUR_PROPERTY.test(property))
      .map((property) => `transition: ${property}`),
    ...keyframeDeclarations(css)
      .filter(({ property }) => COLOUR_PROPERTY.test(property))
      .map(({ name, property }) => `@keyframes ${name}: ${property}`),
  ];
}

/** A React inline style set to a string: `transition: 'color .2s'`, `transitionProperty: "color"` or a template. */
const INLINE_TRANSITION = /(?<![\w$.])(transition|transitionProperty)\s*:\s*(['"`])([^'"`]*)\2/g;

/** Colour each string-valued inline transition animates, as `line label`. */
function inlineColourMotion(source: string): string[] {
  return [...source.matchAll(INLINE_TRANSITION)].flatMap((match) => {
    const line = source.slice(0, match.index ?? 0).split('\n').length;
    const declaration = `${match[1].replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${match[3]};`;
    return colourMotion(`.inline { ${declaration} }`).map((finding) => `${line} ${finding}`);
  });
}

/** Rules whose selector matches, with their declaration block. */
function rulesMatching(source: string, selector: RegExp): { selector: string; body: string }[] {
  return [...stripComments(source).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, text, body]) => ({ selector: text.trim(), body }))
    .filter((rule) => selector.test(rule.selector));
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** Files under the scanned paths whose repo-relative path matches `kind`, sorted. */
function ownedFiles(kind: RegExp): string[] {
  return SCANNED_PATHS.flatMap((entry) => walk(path.join(ROOT, entry)))
    .map((file) => path.relative(ROOT, file))
    .filter((file) => kind.test(file))
    .sort();
}

/** Every CSS file under the scanned paths, relative to the repo root. */
const ownedCss = (): string[] => ownedFiles(/\.css$/);

/** Every TS and TSX source under the scanned paths, tests excluded: they quote the patterns this guard looks for. */
const ownedSource = (): string[] => ownedFiles(/\.tsx?$/).filter((file) => !/__tests__|\.test\./.test(file));

const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('no colour is animated in the owned V3 CSS (SPEC 14.20 S2)', () => {
  const files = ownedCss();

  it('finds every V3 stylesheet, shared and feature sheets alike', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'src/v3/bulk/bulk.css',
        'src/v3/offline/offline.css',
        'src/v3/services/services.css',
        'src/v3/shell/shell.css',
        'src/v3/styles/v3.css',
        'src/v3/sync/sync.css',
        'src/v3/workspace/workspace.css',
      ]),
    );
  });

  it.each(files)('%s has no transition or keyframe that animates a colour', (rel) => {
    expect(colourMotion(read(rel))).toEqual([]);
  });
});

describe('no inline style animates a colour in the owned V3 source (SPEC 14.20 S2)', () => {
  const files = ownedSource();

  it('finds the V3 components and their inline styles', () => {
    expect(files).toEqual(
      expect.arrayContaining(['src/v3/bulk/BulkGrid.tsx', 'src/v3/cell-bar/CellBar.tsx', 'src/v3/shell/AppShell.tsx']),
    );
  });

  it('sets no inline transition that animates a colour', () => {
    expect(files.flatMap((rel) => inlineColourMotion(read(rel)).map((finding) => `${rel}:${finding}`))).toEqual([]);
  });
});

describe('C15 sync chip and C16 conflict strip change in place with no motion', () => {
  it('declare no transition or animation on the chip and strip rules', () => {
    const rules = ownedCss().flatMap((rel) => rulesMatching(read(rel), /\.v3-(?:sync|off-strip)/));
    expect(rules.length).toBeGreaterThan(5);
    expect(rules.filter((rule) => MOTION_DECLARATION.test(rule.body)).map((rule) => rule.selector)).toEqual([]);
  });
});

describe('inline colour motion detector', () => {
  it.each([
    ["const s = { transition: 'background-color .2s ease' };", ['1 transition: background-color']],
    ["const s = { transitionProperty: 'color', transitionDuration: '1s' };", ['1 transition: color']],
    ["const s = { transition: 'transform .2s, opacity .2s' };", []],
    ["const s = { transition: 'none' };", []],
    ['const s = { transition: `border-color ${d}` };', ['1 transition: border-color']],
    ['const s = { transition: `transform ${d}` };', []],
    ["const s = {\n  transition: 'fill 1s',\n};", ['2 transition: fill']],
  ])('%s', (source, expected) => {
    expect(inlineColourMotion(source)).toEqual(expected);
  });
});

describe('colour motion detector', () => {
  it.each([
    ['.a { transition: background-color var(--d-fast) var(--ease), transform var(--d-press); }', ['transition: background-color']],
    ['.a { transition: all .2s; }', ['transition: all']],
    ['.a { transition: .2s ease; }', ['transition: all']],
    ['.a { transition: border-top-color 1s; }', ['transition: border-top-color']],
    ['.a { transition: transform 1s cubic-bezier(.3, 0, .8, .15), color 1s; }', ['transition: color']],
    ['.a { transition-property: box-shadow, opacity; }', ['transition: box-shadow']],
    ['.a { transition: text-decoration 1s; }', ['transition: text-decoration']],
    [
      '.a { transition: outline-color 1s, fill 1s, stroke 1s, text-decoration-color 1s; }',
      ['transition: outline-color', 'transition: fill', 'transition: stroke', 'transition: text-decoration-color'],
    ],
    ['@keyframes k { from { background: red; } to { background: blue; } }', ['@keyframes k: background', '@keyframes k: background']],
    ['@keyframes k { 0% { color: red; transform: none; } }', ['@keyframes k: color']],
    ['.a { transition: transform var(--m-spatial-fast-d) var(--m-spatial-fast); }', []],
    ['.a { transition: transform 1s, opacity 1s, clip-path 1s; }', []],
    ['.a { transition: none !important; transition-duration: 1s; }', []],
    ['/* .a { transition: color 1s; } */ .b { color: red; }', []],
    ['@keyframes k { from { opacity: 0; transform: translateY(1px); } }', []],
  ])('%s', (css, expected) => {
    expect(colourMotion(css)).toEqual(expected);
  });
});
