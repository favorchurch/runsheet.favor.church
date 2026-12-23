import { readFileSync } from 'node:fs';
import path from 'node:path';

/* jsdom does not lay a page out, so this reads the stacking rules themselves. */
const css = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');
const tokens = css('src/v3/styles/tokens.css');
const token = (name: string) => Number(tokens.match(new RegExp(`--${name}:\\s*(\\d+);`))?.[1]);

describe('the list of changes that did not land', () => {
  it('draws a focused entry’s outline inside it, where the scrolling list cannot cut it off', () => {
    expect(css('src/v3/roster/leader/leader.css')).toMatch(/\.v3-lr-fails li:focus-visible \{\s*outline-offset: calc\(var\(--ring\) \* -1\);/);
  });

  it('sits over the bottom nav and under the editor, so it never covers the sheet', () => {
    const leader = css('src/v3/roster/leader/leader.css');
    const at = leader.indexOf('.v3 .v3-lr-fails {');
    const rule = leader.slice(at, leader.indexOf('}', at));
    const [, base, less] = rule.match(/z-index:\s*calc\(var\(--(z-[a-z]+)\) - (\d+)\)/) ?? [];
    const z = token(base) - Number(less);
    expect(z).toBeGreaterThan(token('z-bar'));
    expect(z).toBeLessThan(token('z-scrim'));
    expect(css('src/v3/roster/leader/edit/edit.css')).toMatch(/\.v3-le-layer[^}]*z-index:\s*var\(--z-sheet\)/);
  });
});
