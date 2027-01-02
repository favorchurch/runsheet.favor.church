/**
 * The set column widths of the Songs table (library.css), without a browser: at the narrowest table of each layout,
 * Title has its share and every column holds its widest usual contents. tests/songs-669 measures the real table.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [base, from1180 = ''] = readFileSync(join(__dirname, '..', 'library.css'), 'utf8').split('@media (min-width: 1180px) {');
const SPACE: Record<string, number> = { s1: 4, s5: 24, s7: 48 };

/** `34%`, or a sum of spacing tokens such as `calc(var(--s7) * 2 - var(--s1))`, in px of a table this wide. */
function px(value: string, table: number): number {
  if (value.endsWith('%')) return (table * parseFloat(value)) / 100;
  const sum = value.replace(/^calc\((.*)\)$/, '$1').replace(/var\(--(s\d)\)/g, (_, token) => String(SPACE[token]));
  return sum
    .split(/ (?=[+-] )/)
    .reduce((total, term) => {
      const [product, sign] = [term.replace(/^[+-] /, ''), term.startsWith('-') ? -1 : 1];
      return total + sign * product.split(' * ').reduce((all, factor) => all * Number(factor), 1);
    }, 0);
}

/** The width of each header cell by its place, as the stylesheet sets it. A later rule wins. */
function widths(css: string, table: number): Map<number, number> {
  const set = new Map<number, number>();
  for (const [, cells, value] of css.matchAll(/\.sg-tbl thead th((?::is\()?:nth-child[^{]*)\{ width: ([^;]+); \}/g)) {
    for (const [, place] of cells.matchAll(/nth-child\((\d)\)/g)) set.set(Number(place), px(value, table));
  }
  return set;
}

/** Cell padding on both sides, and the widest words of a column as the stamped picture draws them. */
const holds = (words: number) => words + 24;
const NEEDS: Record<number, [string, number]> = {
  3: ['Original key', holds(63)],
  4: ['BPM', holds(25)],
  5: ['Time', holds(26)],
  6: ['a "Thanksgiving" pill', holds(94)],
  7: ['"30 Sep 2025 · MNL"', holds(112)],
  8: ['Sung with the arrow of its sort', holds(43)],
};

const SHORT = [1, 3, 4, 7, 8];
const ALL = [1, 2, 3, 4, 5, 6, 7, 8];

describe('the columns of the Songs table', () => {
  // The viewport less the side menu (240), the page's padding and the table's border.
  it.each([
    ['600 to 899', 600 - 32 - 2, SHORT, 0.34, false],
    ['900 to 1179', 900 - 240 - 64 - 2, SHORT, 0.34, false],
    ['from 1180', 1180 - 240 - 64 - 2, ALL, 0.24, true],
  ])('%s: Title has its share, and each column holds its words', (_layout, table, shown, title, wide) => {
    const set = widths(wide ? base + from1180 : base, table);
    // From 1180 Artist and Themes are left to share the rest.
    const shared = wide ? [2, 6] : [];
    const taken = shown.filter((place) => !shared.includes(place));
    expect(taken.filter((place) => !set.has(place))).toEqual([]);
    expect(set.get(1)).toBeCloseTo(table * title, 3);

    const rest = table - taken.reduce((sum, place) => sum + set.get(place)!, 0);
    expect(rest).toBeGreaterThanOrEqual(-0.001);
    const narrow = shown
      .filter((place) => NEEDS[place])
      .filter((place) => (shared.includes(place) ? rest / shared.length : set.get(place)!) < NEEDS[place][1])
      .map((place) => NEEDS[place][0]);
    expect(narrow).toEqual([]);
  });

  it('are fixed, so the rows have no say', () => {
    expect(base).toMatch(/\.v3 \.sg-tbl \{[^}]*table-layout: fixed;/);
  });
});
