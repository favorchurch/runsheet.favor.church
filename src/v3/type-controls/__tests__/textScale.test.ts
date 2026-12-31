import fs from 'fs';
import path from 'path';

/**
 * Issue 346 (requirements r3): the text size scales every text element in the Timeline and Bulk edit.
 * A font size reads the scaled --t-* tokens, never the fixed --tc-* base, and nothing floors it at the base
 * size; the scaled tokens are defined on the whole Timeline column and the whole of Bulk edit; and every
 * audited element below resolves, at each of the seven steps, to its Default size times that step.
 */
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const SHEETS = ['workspace/workspace.css', 'bulk/bulk.css', 'actions/actions.css', 'styles/v3.css'];
const typeCss = read('type-controls/type-controls.css');
const tokens = read('styles/tokens.css');

/** The seven steps as the share of Default each must give (63, 75, 88, 100, 113, 125, 150 %). */
const STEPS: Record<string, number> = { '-3': 0.625, '-2': 0.75, '-1': 0.875, '0': 1, '1': 1.125, '2': 1.25, '3': 1.5 };
const BASE = Object.fromEntries(
  [...read('styles/tokens.css').matchAll(/--tc-(2xs|badge|xs|s|m|b|l|xl):\s*(\d+)px/g)].map((m) => [m[1], Number(m[2])]),
);

interface Rule { selectors: string[]; body: string }
const rules = (rel: string): Rule[] =>
  [...read(rel).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
    body: m[2],
  }));
const allRules = SHEETS.flatMap(rules);

/** Every font-size declared for an element whose own (last) compound selector is exactly `last`. */
const declared = (last: string): string[] =>
  allRules.flatMap((rule) => {
    if (!rule.selectors.some((s) => s.split(' ').pop() === last)) return [];
    const value = /(?:^|[;\s])font-size\s*:\s*([^;]+)/.exec(rule.body);
    return value ? [value[1].trim()] : [];
  });

/**
 * Each audited text element, as the class it carries and the token it reads at Default. An element with no
 * size of its own (entries with token null) inherits from its row or cell, which the sizes below cover.
 */
const TIMELINE: [string, string, string][] = [
  ['times', '.v3-act-start', 'b'],
  ['am/pm', '.v3-act-ap', 'xs'],
  ['durations', '.v3-act-dur', 's'],
  ['activity titles', '.v3-act-title', 'b'],
  ['people lines', '.v3-act-ppl', 'm'],
  ['song titles', '.v3-act-wsub', 's'],
  ['notes lines', '.v3-act-mc', 's'],
  ['team lines', '.v3-act-teams', 's'],
  ['notes', '.v3-act-note', 'm'],
  ['key badges', '.v3-act-key', 'xs'],
  ['column header strip', '.v3-ws-cols', 'xs'],
  ['unseen change bar', '.v3-chg-bar', 's'],
  ['planned end', '.v3-ws-end', 's'],
  ['swipe buttons', '.v3-ws-act-b', 's'],
];
const BULK: [string, string, string][] = [
  ['grid text', '.v3-bk-grid', 'm'],
  ['grid header strip', '.v3-bk-grid thead th', 's'],
  ['grid header numbers', '.v3-bk-hn', 'xs'],
  ['grid notes', '.v3-bk-grid .v3-note', 's'],
  ['footer', '.v3-bk-foot', 's'],
  ['key badges', '.v3-cmp-key', 'xs'],
];

describe('text size reaches every text element in the Timeline and Bulk edit', () => {
  it.each(['workspace/workspace.css', 'bulk/bulk.css', 'actions/actions.css'])(
    '%s sets no font size from the fixed --tc-* base or a floor on it',
    (rel) => {
      const fixed = [...read(rel).matchAll(/font(?:-size)?\s*:[^;{}]*var\(--tc-[^;{}]*/g)].map((match) => match[0]);
      expect(fixed).toEqual([]);
    },
  );

  it('defines the scaled tokens on the Timeline column and all of Bulk edit, not only on rows and cells', () => {
    // Bulk edit's change bar and Key roles are inside .v3-bk (issue 520, tableScroll.test.tsx).
    const scope = typeCss.slice(0, typeCss.indexOf('--t-2xs:'));
    expect(scope).toContain('.v3 .v3-ws-tl,');
    expect(scope).toContain('.v3 .v3-bk,');
    expect(scope).toContain('.v3 .v3-ws-list');
  });

  it('gives the header inside Bulk edit every fixed step back (issue 520)', () => {
    const body = /\.v3 \.v3-bk \.v3-ws-top,\s*\.v3 \.v3-bk \.v3-bk-strip \{([^}]*)\}/.exec(typeCss)?.[1] ?? '';
    for (const token of Object.keys(BASE)) {
      expect(body).toContain(`--t-${token}: var(--tc-${token});`);
      // The base is the step every other header has.
      expect(tokens).toContain(`--t-${token}: ${BASE[token]}px;`);
      expect(tokens).toContain(`--tc-${token}: ${BASE[token]}px;`);
    }
  });

  it('defines each scaled token as its base times the step', () => {
    for (const token of Object.keys(BASE)) {
      expect(typeCss).toContain(`--t-${token}: calc(var(--tc-${token}) * var(--tc, 1))`);
    }
  });

  it('defines all seven steps, Default being none', () => {
    for (const [step, scale] of Object.entries(STEPS)) {
      if (step === '0') continue;
      expect(typeCss).toContain(`html[data-tc-size='${step}'] .v3 { --tc: ${scale}; }`);
    }
  });

  describe.each([
    ['Timeline', TIMELINE],
    ['Bulk edit', BULK],
  ] as const)('%s: each audited element follows the scale', (_view, elements) => {
    it.each(elements)('%s (%s) reads a scaled token and is the Default size times the step at all seven steps', (_name, selector, token) => {
      const sizes = declared(selector.split(' ').pop() as string);
      expect(sizes.length).toBeGreaterThan(0);
      for (const size of sizes) expect(size).toMatch(/^var\(--t-(2xs|badge|xs|s|m|b|l|xl)\)$/);
      expect(sizes).toContain(`var(--t-${token})`);
      for (const [step, scale] of Object.entries(STEPS)) {
        const tc = step === '0' ? 1 : Number(new RegExp(`html\\[data-tc-size='${step}'\\] \\.v3 \\{ --tc: ([\\d.]+); \\}`).exec(typeCss)?.[1]);
        expect(BASE[token] * tc).toBeCloseTo(BASE[token] * scale);
      }
    });
  });

  it('audits only classes the components still render', () => {
    const source = ['workspace/ActivityItem.tsx', 'workspace/ServiceWorkspace.tsx', 'bulk/BulkGrid.tsx', 'workspace/Changes.tsx']
      .map((rel) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8'))
      .join('\n');
    for (const [, selector] of [...TIMELINE, ...BULK]) {
      const cls = (selector.split(' ').pop() as string).slice(1);
      if (cls === 'v3-bk-grid' || cls === 'v3-cmp-key' || cls === 'v3-note' || cls === 'th') continue;
      expect(source).toContain(cls);
    }
  });
});
