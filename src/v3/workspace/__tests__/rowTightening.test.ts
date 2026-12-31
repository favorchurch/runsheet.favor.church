/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

/* Issue 330 (Gold Stamped Rev 1): the stylesheet contract. jsdom does not lay out, so the sizes the target
   fixes are read from the rules here: row padding and gap per text size, the two-line row heights they make,
   the wide row's container rule, the two header bars, the right column's widths and the compare Edit icon. */

const ROOT = join(__dirname, '../../..');
const tokens = readFileSync(join(ROOT, 'v3/styles/tokens.css'), 'utf8');
const workspace = readFileSync(join(ROOT, 'v3/workspace/workspace.css'), 'utf8');
const actions = readFileSync(join(ROOT, 'v3/actions/actions.css'), 'utf8');
const issue330 = workspace.slice(workspace.indexOf('/* ================= Issue 330'));

function px(name: string): number {
  const match = tokens.match(new RegExp(`--${name}:\\s*([\\d.]+)px;`));
  if (!match) throw new Error('no token ' + name);
  return Number(match[1]);
}

/** The declarations of the first rule with exactly this selector in a stylesheet. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|[}\\n])\\s*${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error('no rule ' + selector);
  return match[1];
}

const STEPS = [
  { size: -3, scale: 0.625, pad: 5, gap: 8, row: 37.5 },
  { size: -2, scale: 0.75, pad: 6, gap: 9, row: 42 },
  { size: -1, scale: 0.875, pad: 7, gap: 10, row: 48.6 },
  { size: 0, scale: 1, pad: 8, gap: 12, row: 55.5 },
  { size: 1, scale: 1.125, pad: 8, gap: 12, row: 60.4 },
  { size: 2, scale: 1.25, pad: 9, gap: 12, row: 67.4 },
  { size: 3, scale: 1.5, pad: 10, gap: 12, row: 79.3 },
];

/** The row padding and gap a text size gets, following its variables to their tokens. */
function stepValues(size: number): { pad: number; gap: number } {
  const own = size === 0 ? '' : tokens.match(new RegExp(`html\\[data-tc-size='${size}'\\] \\.v3 \\{([^}]*)\\}`))?.[1] ?? '';
  const base = rule(tokens, '.v3');
  const pick = (name: string) => {
    const decl = (own.match(new RegExp(`--${name}:\\s*var\\(--([\\w-]+)\\)`)) ?? base.match(new RegExp(`--${name}:\\s*var\\(--([\\w-]+)\\)`)))!;
    return px(decl[1]);
  };
  return { pad: pick('row-pad'), gap: pick('row-gap') };
}

function lineHeight(selector: string): number {
  return Number(rule(issue330, selector).match(/line-height:\s*([\d.]+)/)![1]);
}

describe('rows at every text size (issue 330, section 3.3)', () => {
  it.each(STEPS)('size $size: padding $pad, gap $gap', ({ size, pad, gap }) => {
    expect(stepValues(size)).toEqual({ pad, gap });
  });

  it('pads rows by the step and has no minimum height', () => {
    const row = rule(issue330, '.v3 .v3-ws-list .v3-act-h');
    expect(row).toMatch(/padding-top: var\(--row-pad\)/);
    expect(row).toMatch(/padding-bottom: var\(--row-pad\)/);
    expect(row).toMatch(/column-gap: var\(--row-gap\)/);
    expect(row).toMatch(/min-height: 0/);
    expect(row).toMatch(/grid-template-columns: var\(--time-col\) minmax\(0, 1fr\) var\(--ic\)/);
  });

  it.each(STEPS)('size $size: a two-line row (time over length, title over people) is $row px', ({ scale, pad, row }) => {
    const title = lineHeight('.v3 .v3-ws-list .v3-act-title');
    const people = lineHeight('.v3 .v3-ws-list .v3-act-ppl');
    expect([title, people]).toEqual([1.25, 1.3]);
    const timeColumn = 16 * scale * 1.25 + Math.max(12, 13 * scale) * 1.25;
    const activity = 16 * scale * title + 15 * scale * people;
    expect(Math.round((Math.max(timeColumn, activity) + 2 * pad) * 10) / 10).toBe(row);
  });

  it('tightens the muted lines and the key badge, and keeps the AM or PM from growing the line', () => {
    expect(lineHeight('.v3 .v3-ws-list .v3-act-key')).toBe(1.35);
    expect(rule(issue330, '.v3 .v3-ws-list .v3-act-ap')).toMatch(/line-height: 1;/);
    expect(issue330).toMatch(/\.v3 \.v3-ws-list \.v3-act-sub,\s*\.v3 \.v3-ws-list \.v3-act-sub:has\(> \.v3-ws-lens\) \{\s*line-height: 1\.35;/);
  });

  it('sizes the time column 92 x scale (58 floor), 80 x scale (56 floor) under 600', () => {
    expect([px('tc-time-col'), px('tc-time-min'), px('tc-time-col-phone'), px('tc-time-min-phone')]).toEqual([92, 58, 80, 56]);
    expect(rule(issue330, '.v3 .v3-ws .v3-ws-list')).toMatch(/--time-col: max\(var\(--tc-time-min\), var\(--time-was\)\)/);
    expect(issue330).toMatch(/@media \(max-width: 599px\) \{\s*\.v3 \.v3-ws \.v3-ws-list \{\s*--time-col: max\(var\(--tc-time-min-phone\), calc\(var\(--tc-time-col-phone\) \* var\(--tc, 1\)\)\);/);
  });

  it('centres a 20px chevron on the title line, and makes the Manila time strip 36 high', () => {
    expect(rule(issue330, '.v3 .v3-ws-list .v3-act-h > .v3-chev')).toMatch(/margin-top: calc\(\(var\(--t-b\) \* 1\.25 - var\(--ic\)\) \/ 2\)/);
    expect(px('ws-now-h')).toBe(36);
    expect(rule(issue330, '.v3 .v3-ws-now')).toMatch(/min-height: var\(--ws-now-h\)/);
  });
});

describe('desktop layout (issue 330, sections 3.1, 3.2, 3.4, 3.5)', () => {
  it('uses the wide row when the timeline column is 600 or wider, from 900, whatever the rail or right column', () => {
    expect(issue330).toMatch(/\n\.v3 \.v3-ws-tl \{\s*container: ws-tl \/ inline-size;/);
    const wide = issue330.slice(issue330.indexOf('@container ws-tl (min-width: 600px)'));
    expect(issue330).toMatch(/@media \(min-width: 900px\) \{\s*@container ws-tl \(min-width: 600px\) \{/);
    expect(wide).toMatch(/grid-template-columns: var\(--time-col\) minmax\(0, 5fr\) minmax\(0, 6fr\) var\(--ic\)/);
  });

  it('has two header bars from 900: 60 and 48', () => {
    expect([px('ws-bar1-h'), px('ws-bar2-h'), px('ws-chip-h')]).toEqual([60, 48, 36]);
  });

  it('makes the right column 320 wide from 1180 and 400 from 1440, and collapses it from the device choice', () => {
    expect(px('ws-side-mid')).toBe(320);
    expect(px('side')).toBe(400);
    expect(workspace).toMatch(/@media \(min-width: 1180px\) \{\s*\.v3 \.v3-ws \{\s*--ws-side: var\(--ws-side-mid\);/);
    expect(workspace).toMatch(/@media \(min-width: 1440px\) \{\s*\.v3 \.v3-ws \{\s*--ws-side: var\(--side\);/);
    expect(issue330).toMatch(/html\[data-ws-side='closed'\] \.v3 \.v3-ws-side \{\s*display: none;/);
  });

  it('puts Share in the first bar from 900', () => {
    expect(actions).toMatch(/@media \(min-width: 900px\) \{\s*\.v3 \.v3-act-share \{\s*display: inline-flex;/);
  });
});

describe('the compare Edit icon (issue 330, section 3.6)', () => {
  it('is a 32px box with an 18px icon and a 44px hit area, quiet at rest', () => {
    expect([px('cmp-edit'), px('cmp-edit-ic'), px('touch')]).toEqual([32, 18, 44]);
    const box = rule(actions, '.v3 .v3-cmp-t a.v3-cmp-edit');
    expect(box).toMatch(/width: var\(--cmp-edit\)/);
    expect(box).toMatch(/border-radius: var\(--r1\)/);
    expect(box).toMatch(/color: var\(--muted\)/);
    expect(rule(actions, '.v3 .v3-cmp-t a.v3-cmp-edit::after')).toMatch(/inset: calc\(\(var\(--touch\) - var\(--cmp-edit\)\) \/ -2\)/);
  });

  it('shows its tooltip after 400ms of hover and at once on keyboard focus', () => {
    expect(tokens).toContain('--tip-delay: 400ms');
    expect(actions).toMatch(/a\.v3-cmp-edit:hover \.v3-cmp-tip \{\s*opacity: 1;\s*transition: opacity 0s var\(--tip-delay\);/);
    expect(actions).toMatch(/a\.v3-cmp-edit:focus-visible \.v3-cmp-tip \{\s*opacity: 1;\s*transition: none;/);
  });

  it('marks "You were here" in --accent-text, never --accent', () => {
    const mark = actions.slice(actions.indexOf('/* "You were here"'), actions.indexOf('.v3 .v3-cmp-t .v3-cmp-here {') + 200);
    expect(mark).toContain('background: var(--accent-text)');
    expect(mark).toContain('color: var(--accent-text)');
    expect(mark).not.toMatch(/var\(--accent\)/);
  });
});
