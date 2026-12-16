/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

/* F16: the reordering bar leaves its count out under 420 px from the first paint, so it is a width query in the
   stylesheet and not a flag set after hydration. F8 and F22 pin the reordering rows' title column and the cancel ring. */

const css = readFileSync(join(__dirname, '../workspace.css'), 'utf8');
const tsx = readFileSync(join(__dirname, '../ServiceWorkspace.tsx'), 'utf8');

/** The declaration bodies of a selector inside every "@media (<query>)" block. */
function inMedia(query: string, selector: string): string[] {
  const out: string[] = [];
  const open = new RegExp(`@media \\(${query}\\) \\{`, 'g');
  for (const m of css.matchAll(open)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (depth > 0 && i < css.length) {
      if (css[i] === '{') depth++;
      if (css[i] === '}') depth--;
      i++;
    }
    for (const rule of css.slice(start, i - 1).matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (rule[1].trim() === selector) out.push(rule[2]);
    }
  }
  return out;
}

describe('reordering bar under 420 px (F16)', () => {
  it('hides the count with a width query', () => {
    expect(inMedia('max-width: 419px', '.v3 .v3-wsbar-count').some((body) => /display:\s*none/.test(body))).toBe(true);
  });

  it('lays the title out in a column and drops the dot under 420 px, also from the first paint', () => {
    expect(inMedia('max-width: 419px', '.v3 .v3-wsbar-title').some((body) => /flex-direction:\s*column/.test(body))).toBe(true);
    expect(inMedia('max-width: 419px', '.v3 .v3-wsbar-dot').some((body) => /display:\s*none/.test(body))).toBe(true);
  });

  it('no longer depends on a script-set attribute', () => {
    expect(css).not.toMatch(/data-slim/);
    expect(tsx).not.toMatch(/data-slim/);
  });
});

describe('reordering rows and cancel zone (F8, F22)', () => {
  it('starts the title column 12 px left of the full time column under 600 (108 px at 390)', () => {
    const rules = inMedia('max-width: 599px', '.v3 .v3-ws .v3-act-condensed .v3-act-h');
    expect(rules.some((body) => /grid-template-columns:\s*calc\(var\(--time-col\) - var\(--s3\)\) minmax\(0, 1fr\) calc\(var\(--s7\) \+ var\(--s1\) - var\(--s4\)\)/.test(body))).toBe(true);
  });

  it('draws a thin resting ring on the cancel zone that the 4 px ring replaces', () => {
    const rest = css.match(/\.v3 \.v3-ws-cancel \{([^}]*)\}/)?.[1] ?? '';
    expect(rest).toMatch(/box-shadow:\s*inset 0 0 0 2px var\(--nav-muted\)/);
    expect(css).toMatch(/\.v3-ws-cancel\[data-over\] \{[^}]*inset 0 0 0 var\(--s1\) var\(--bad\)/);
  });
});
