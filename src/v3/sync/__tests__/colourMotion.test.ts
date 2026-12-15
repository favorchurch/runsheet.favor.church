import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../../..');

/**
 * Folders the guard scans, relative to the repo root: the folders T8 owns. Data, not logic, so the lane
 * fix can widen it to all of src/v3 at compose.
 */
const SCANNED_PATHS = [
  'src/v3/events',
  'src/v3/history',
  'src/v3/cell-bar',
  'src/v3/offline',
  'src/v3/sync',
  'src/v3/bulk',
  'src/v3/templates',
  'src/v3/batch',
];

/** The shared stylesheet that holds the base chip rule (.v3-sync, C15). It is outside the owned folders, so C15 reads it on its own. */
const CHIP_SHEET = 'src/v3/styles/v3.css';

/** The chip and strip components. They change in place, so their source starts no animation and sets no transition. */
const CHIP_COMPONENTS = ['src/v3/sync/SyncChip.tsx', 'src/v3/offline/Strips.tsx'];

/** A line that starts an animation or sets a transition in component source. */
const MOTION_SOURCE = /\.animate\(|(?<![\w$])(?:transition|animation)\w*\s*[:=]/i;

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

/** Properties a transition shorthand animates. A segment that names no property animates 'all'. */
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

/** Index of the brace that closes the block opened at 'open'. */
function blockBody(css: string, open: number): string {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  return css.slice(open + 1);
}

function keyframeDeclarations(css: string): { name: string; property: string }[] {
  return [...css.matchAll(/@(?:-[a-z]+-)?keyframes\s+([\w-]+)\s*\{/g)].flatMap((match) => {
    const body = blockBody(css, (match.index ?? 0) + match[0].length - 1);
    return [...body.matchAll(/([a-z-]+)\s*:[^;{}]*/g)].map(([, property]) => ({ name: match[1], property }));
  });
}

/** Colour the stylesheet animates through a transition or a keyframe. CSS names are case-blind, so the source is lowercased. */
function colourMotion(source: string): string[] {
  const css = stripComments(source).toLowerCase();
  return [
    ...transitionProperties(css)
      .filter((property) => COLOUR_PROPERTY.test(property))
      .map((property) => `transition: ${property}`),
    ...keyframeDeclarations(css)
      .filter(({ property }) => COLOUR_PROPERTY.test(property))
      .map(({ name, property }) => `@keyframes ${name}: ${property}`),
  ];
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

/** Files under the scanned paths whose repo-relative path matches 'kind', sorted, with forward slashes. */
function ownedFiles(kind: RegExp): string[] {
  return SCANNED_PATHS.flatMap((entry) => walk(path.join(ROOT, entry)))
    .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
    .filter((file) => kind.test(file))
    .sort();
}

/** Every CSS file under the scanned paths. */
const ownedCss = (): string[] => ownedFiles(/\.css$/);

/** Every TS, TSX and JS source under the scanned paths, tests excluded: they quote the patterns this guard looks for. */
const ownedSource = (): string[] =>
  ownedFiles(/\.[cm]?[jt]sx?$/).filter((file) => !/(^|\/)__tests__\/|\.(test|spec)\./.test(file));

/** Blanks line and block comments in TS or TSX, keeping line numbers. */
function blankComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/[^\n]*/gm, (comment) => comment.replace(/[^\n]/g, ' '));
}

/** Lines of component source that start an animation or set a transition, as 'line text'. Comments are blank. */
function motionLines(source: string): string[] {
  return blankComments(source)
    .split('\n')
    .flatMap((text, index) => (MOTION_SOURCE.test(text) ? [`${index + 1} ${text.trim()}`] : []));
}

/** Where a transition value starts: an object key or assignment (transition:, 'transition':, .style.transition =, vendor prefix allowed), or setProperty('transition', */
const INLINE_TRANSITION =
  /(?:(?<![\w$.])|\.style\.)(?:Webkit|Moz|ms)?([Tt]ransition(?:-?[Pp]roperty)?)['"]?\s*[:=]|\.setProperty\(\s*['"]([Tt]ransition(?:-?[Pp]roperty)?)['"]\s*,/g;

/** The source from 'start' to the end of its value: the first ; ) ] or } outside brackets and strings, and the first comma too when 'commas' is set. */
function valueSpan(source: string, start: number, commas = true): string {
  let depth = 0;
  let quote: string | undefined;
  let end = start;
  for (; end < source.length; end++) {
    const char = source[end];
    if (quote) {
      if (char === '\\') end++;
      else if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char;
    } else if ('([{'.includes(char)) {
      depth++;
    } else if (')]}'.includes(char)) {
      if (depth === 0) break;
      depth--;
    } else if ((char === ';' || (commas && char === ',')) && depth === 0) {
      break;
    }
  }
  return source.slice(start, end);
}

/** One-based line of a character offset. */
const lineAt = (source: string, index: number): number => source.slice(0, index).split('\n').length;

/** Each string or template literal in a value, with its ${ interpolations blanked. */
function literalsIn(span: string): string[] {
  return [...span.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((match) =>
    (match[1] ?? match[2] ?? match[3]).replace(/\$\{[^}]*\}/g, '§'),
  );
}

/** A template literal; its body is CSS when it holds a stylesheet, or a string value when it sits in a style value. */
const TEMPLATE_LITERAL = /`((?:[^`\\]|\\.)*)`/g;

/** Colour each inline transition animates, as 'line label'. A value with no string literal to read is reported as unverified. */
function inlineColourMotion(source: string): string[] {
  const code = blankComments(source);
  const templates = [...code.matchAll(TEMPLATE_LITERAL)].map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length]);
  return [...code.matchAll(INLINE_TRANSITION)]
    .filter((match) => !templates.some(([from, to]) => (match.index ?? 0) > from && (match.index ?? 0) < to))
    .flatMap((match) => {
    const start = match.index ?? 0;
    const line = lineAt(code, start);
    const span = valueSpan(code, start + match[0].length);
    const literals = literalsIn(span);
    if (literals.length === 0) return [`${line} unverified value: ${span.trim()}`];
    const property = /property$/i.test(match[1] ?? match[2]) ? 'transition-property' : 'transition';
    return literals.flatMap((value) =>
      colourMotion(`.inline { ${property}: ${value}; }`).map((finding) => `${line} ${finding}`),
    );
  });
}

/** CSS inside template literals (styled blocks, style tags), interpolations blanked, checked as stylesheets. */
function templateColourMotion(source: string): string[] {
  const code = blankComments(source);
  return [...code.matchAll(TEMPLATE_LITERAL)].flatMap((match) => {
    const line = lineAt(code, match.index ?? 0);
    return colourMotion(match[1].replace(/\$\{[^}]*\}/g, '§')).map((finding) => `${line} ${finding}`);
  });
}

/** Names an animate call receives in one source: element.animate arguments and motion wrapper arguments alike. */
function animateArguments(source: string): Set<string> {
  const code = blankComments(source);
  return new Set(
    [...code.matchAll(/\.animate\(/g)].flatMap((match) =>
      [...valueSpan(code, (match.index ?? 0) + match[0].length, false).matchAll(/[A-Za-z_$][\w$]*/g)].map((name) => name[0]),
    ),
  );
}

/** Colour keys in a keyframe list that starts at 'bodyStart' in code, as 'line animate keyframe: property'. */
function keyframeColours(code: string, bodyStart: number, list: string): string[] {
  return [...list.matchAll(/['"]?([A-Za-z-]+)['"]?\s*:/g)].flatMap((key) => {
    const property = key[1].replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    return COLOUR_PROPERTY.test(property)
      ? [`${lineAt(code, bodyStart + (key.index ?? 0))} animate keyframe: ${property}`]
      : [];
  });
}

/** Colour keys in the keyframe lists written inside animate calls. */
function animateLiteralColours(source: string): string[] {
  const code = blankComments(source);
  return [...code.matchAll(/\.animate\(/g)].flatMap((match) => {
    const start = (match.index ?? 0) + match[0].length;
    const args = valueSpan(code, start, false);
    return [...args.matchAll(/\[/g)].flatMap((open) => {
      const bodyStart = start + (open.index ?? 0) + 1;
      return keyframeColours(code, bodyStart, valueSpan(code, bodyStart, false));
    });
  });
}

/** Colour keys in array constants that an animate call receives by name, such as OPAQUE or GONE. */
function keyframeConstantColours(source: string, animated: Set<string>): string[] {
  const code = blankComments(source);
  return [...code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]*)?=\s*\[/g)].flatMap((match) => {
    if (!animated.has(match[1])) return [];
    const bodyStart = (match.index ?? 0) + match[0].length;
    return keyframeColours(code, bodyStart, valueSpan(code, bodyStart, false));
  });
}

/** Colour keyframes an animate call receives: the lists it contains, and the array constants it names. */
function animateColourMotion(source: string, animated: Set<string> = animateArguments(source)): string[] {
  return [...animateLiteralColours(source), ...keyframeConstantColours(source, animated)];
}

/** Colour a source file animates through an inline transition, a stylesheet in a template literal or a keyframe. */
const sourceMotion = (source: string, animated: Set<string> = animateArguments(source)): string[] => [
  ...inlineColourMotion(source),
  ...templateColourMotion(source),
  ...animateColourMotion(source, animated),
];

const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('no colour is animated in the owned V3 CSS (SPEC 14.20 S2)', () => {
  const files = ownedCss();

  it('finds every stylesheet in the owned folders', () => {
    expect(files).toEqual(expect.arrayContaining([
        'src/v3/bulk/bulk.css',
        'src/v3/offline/offline.css',
        'src/v3/sync/sync.css',
        'src/v3/templates/templates.css',
    ]));
  });

  it.each(files)('%s has no transition or keyframe that animates a colour', (rel) => {
    expect(colourMotion(read(rel))).toEqual([]);
  });
});

describe('no inline style animates a colour in the owned V3 source (SPEC 14.20 S2)', () => {
  const files = ownedSource();

  it('finds the owned components and their inline styles', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'src/v3/bulk/BulkGrid.tsx',
        'src/v3/cell-bar/CellBar.tsx',
        'src/v3/offline/OfflineWorkspace.tsx',
        'src/v3/sync/SyncChip.tsx',
      ]),
    );
  });

  it('sets no inline transition, template stylesheet or keyframe that animates a colour', () => {
    const animated = new Set(files.flatMap((rel) => [...animateArguments(read(rel))]));
    expect(files.flatMap((rel) => sourceMotion(read(rel), animated).map((finding) => `${rel}:${finding}`))).toEqual([]);
  });
});

describe('C15 sync chip and C16 conflict strip change in place with no motion', () => {
  it('declare no transition or animation on the chip and strip rules', () => {
    const rules = [...ownedCss(), CHIP_SHEET].flatMap((rel) => rulesMatching(read(rel), /\.v3-(?:sync|off-strip)/));
    expect(rules.length).toBeGreaterThan(5);
    expect(rules.filter((rule) => MOTION_DECLARATION.test(rule.body)).map((rule) => rule.selector)).toEqual([]);
  });

  it.each(CHIP_COMPONENTS)('%s starts no animation and sets no transition', (rel) => {
    expect(motionLines(read(rel))).toEqual([]);
  });
});

describe('component motion detector', () => {
  it.each([
    ['el.animate([{ opacity: 0 }], 200);', ['1 el.animate([{ opacity: 0 }], 200);']],
    ["const s = { transition: 'opacity 1s' };", ['1 const s = { transition: \'opacity 1s\' };']],
    ["el.style.transitionProperty = 'color';", ['1 el.style.transitionProperty = \'color\';']],
    ["const TabTransition = lazy(() => import('./TabTransition'));", []],
    ["// el.animate(frames, 200);\nconst a = 1;", []],
  ])('%s', (source, expected) => {
    expect(motionLines(source)).toEqual(expected);
  });
});

describe('inline colour motion detector', () => {
  it.each([
    ["const s = { transition: 'background-color .2s ease' };", ['1 transition: background-color']],
    ["const s = { transitionProperty: 'color', transitionDuration: '1s' };", ['1 transition: color']],
    ['const s = { transition: "color 1s" };', ['1 transition: color']],
    ["const s = { transitionProperty: 'opacity, color' };", ['1 transition: color']],
    ["const s = { transition: 'all .2s' };", ['1 transition: all']],
    ["const s = { transition: 'transform .2s, opacity .2s' };", []],
    ["const s = { transition: 'none' };", []],
    ['const s = { transition: `border-color ${d}` };', ['1 transition: border-color']],
    ['const s = { transition: `transform ${d}` };', []],
    ['const s = { transition: `${d}ms color` };', ['1 transition: color']],
    ['const s = { transition: `opacity ${d}, background-color ${d}` };', ['1 transition: background-color']],
    ["const s = { transition: reduced ? 'none' : 'color .2s' };", ['1 transition: color']],
    ['const s = { transition: `${on ? "x" : "y"} color 1s` };', ['1 transition: color']],
    ["const s = { 'transition': 'fill 1s', WebkitTransition: 'color 1s' };", ['1 transition: fill', '1 transition: color']],
    ["el.style.transition = 'stroke 1s';", ['1 transition: stroke']],
    ["el.style.setProperty('transition', 'outline-color 1s');", ['1 transition: outline-color']],
    ["const s = {\n  transition: 'fill 1s',\n};", ['2 transition: fill']],
    ['const s = { transition: TRANSITION };', ['1 unverified value: TRANSITION']],
    ["// transition: 'color 1s' is banned\nconst s = {};", []],
    ["const transition = () => import('./TabTransition');", []],
    ['const css = `.row { transition: fill 1s; }`;', []],
  ])('%s', (source, expected) => {
    expect(inlineColourMotion(source)).toEqual(expected);
  });
});

describe('animate call detector', () => {
  it.each([
    ["el.animate([{ backgroundColor: 'red' }, { backgroundColor: 'blue' }], 300);", ['1 animate keyframe: background-color', '1 animate keyframe: background-color']],
    ["el.animate([{ transform: 'none', opacity: 0 }], 200);", []],
    ['el.animate(frames, 200);', []],
    ["motion.animate(panel, [{ color: 'red' }], 'effects');", ['1 animate keyframe: color']],
    ["motion.animate(panel, OPAQUE, 'effects', { fill: 'both' });", []],
    ["el.animate(\n  [{ fill: 'red' }],\n  300,\n);", ['2 animate keyframe: fill']],
    ["const FADE = [{ color: 'red' }, { color: 'blue' }];\nmotion.animate(el, FADE, 'effects');", ['1 animate keyframe: color', '1 animate keyframe: color']],
    ["const FADE = [{ color: 'red' }];\nconst unused = FADE;", []],
    ["const BOTH = { fill: 'both' } as const;\nel.animate([{ opacity: 0 }], BOTH);", []],
    ["const FADE = [{ 'background-color': 'red' }];\nel.animate(FADE, 300);", ['1 animate keyframe: background-color']],
    ["el.animate([{ borderTopColor: 'red' }, { outlineColor: 'blue' }, { boxShadow: '0 0 1px red' }], 200);", ['1 animate keyframe: border-top-color', '1 animate keyframe: outline-color', '1 animate keyframe: box-shadow']],
    ["const OPAQUE = [{ opacity: 0 }, { opacity: 1 }];\nmotion.animate(scrim, OPAQUE, 'effects');", []],
  ])('%s', (source, expected) => {
    expect(animateColourMotion(source)).toEqual(expected);
  });
});

describe('stylesheet in a template literal detector', () => {
  it.each([
    ['const css = `.row { transition: background-color 1s; }`;', ['1 transition: background-color']],
    ['const css = `@keyframes k { from { color: red; } }`;', ['1 @keyframes k: color']],
    ['const css = `.a { transition: transform ${d}ms; }`;', []],
  ])('%s', (source, expected) => {
    expect(templateColourMotion(source)).toEqual(expected);
  });

  it('sourceMotion reads inline transitions and template stylesheets alike', () => {
    expect(sourceMotion("const a = { transition: `color 1s` };\nconst css = `.row { transition: fill 1s; }`;\nel.animate([{ color: 'red' }], 300);")).toEqual([
      '1 transition: color',
      '2 transition: fill',
      '3 animate keyframe: color',
    ]);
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
    ['.a { TRANSITION: BACKGROUND-COLOR 1S; }', ['transition: background-color']],
    ['@keyframes k { from { background: red; } to { background: blue; } }', ['@keyframes k: background', '@keyframes k: background']],
    ['@keyframes k { 0% { color: red; transform: none; } }', ['@keyframes k: color']],
    ['@-webkit-keyframes k { from { color: red } }', ['@keyframes k: color']],
    ['.a { transition: transform var(--m-spatial-fast-d) var(--m-spatial-fast); }', []],
    ['.a { transition: transform 1s, opacity 1s, clip-path 1s; }', []],
    ['.a { transition: none !important; transition-duration: 1s; }', []],
    ['/* .a { transition: color 1s; } */ .b { color: red; }', []],
    ['@keyframes k { from { opacity: 0; transform: translateY(1px); } }', []],
  ])('%s', (css, expected) => {
    expect(colourMotion(css)).toEqual(expected);
  });
});
