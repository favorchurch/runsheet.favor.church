import fs from 'fs';
import path from 'path';

/**
 * Issue 346 (requirements r3): the text size scales every text element in the Timeline and Bulk edit.
 * A font size reads the scaled --t-* tokens, never the fixed --tc-* base, and nothing floors it at the base
 * size; and the scaled tokens are defined on the whole Timeline column and the whole of Bulk edit.
 */
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('text size reaches every text element in the Timeline and Bulk edit', () => {
  const sheets = ['workspace/workspace.css', 'bulk/bulk.css', 'actions/actions.css'];

  it.each(sheets)('%s sets no font size from the fixed --tc-* base or a floor on it', (rel) => {
    const fixed = [...read(rel).matchAll(/font(?:-size)?\s*:[^;{}]*var\(--tc-[^;{}]*/g)].map((match) => match[0]);
    expect(fixed).toEqual([]);
  });

  it('defines the scaled tokens on the Timeline column and on all of Bulk edit, not only on rows and cells', () => {
    const css = read('type-controls/type-controls.css');
    const scope = css.slice(0, css.indexOf('--t-2xs:'));
    expect(scope).toContain('.v3 .v3-ws-tl');
    expect(scope).toContain('.v3 .v3-bk,');
    expect(scope).toContain('.v3 .v3-ws-list');
  });
});
