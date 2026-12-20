import fs from 'fs';
import path from 'path';

const read = (file: string) => fs.readFileSync(path.join(__dirname, file), 'utf8');
const typeCss = read('../type-controls.css');
const workspaceCss = read('../../workspace/workspace.css');
const editorCss = read('../../editor/editor.css');

/** The rule block that a selector list ending in `{` opens. */
const ruleWith = (css: string, selector: string) => {
  const at = css.indexOf(selector);
  expect(at).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('content fonts per surface', () => {
  it('sets Inter on the Timeline only when picked, and in the grid and compare table unless Favorvetica is picked', () => {
    const rule = ruleWith(typeCss, "html[data-tc-font='inter'] .v3 .v3-ws-list,");
    expect(rule).toContain("html:not([data-tc-font='favor']) .v3 .v3-bk-grid tbody,");
    expect(rule).toContain("html:not([data-tc-font='favor']) .v3 .v3-cmp-tb tbody {");
    expect(rule).toContain('font-family: var(--f-ui)');
    expect(rule).toContain('--f-ui: var(--font-inter)');
    expect(typeCss).not.toContain("html[data-tc-font='inter'] .v3 .v3-bk-grid");
  });

  it('tightens Favor Sans word gaps wherever Favorvetica shows', () => {
    const rule = ruleWith(workspaceCss, "html:not([data-tc-font='inter']) .v3 .v3-ws-list,");
    expect(rule).toContain("html[data-tc-font='favor'] .v3 .v3-bk-grid tbody,");
    expect(rule).toContain("html[data-tc-font='favor'] .v3 .v3-cmp-tb tbody {");
    expect(rule).toContain('word-spacing: var(--tc-ws-favor)');
  });

  it('sets what people type in the activity editor in Inter, apart from the Aa choice', () => {
    const rule = ruleWith(editorCss, '.v3 .v3-ed input.v3-ed-type,');
    expect(rule).toContain('.v3 .v3-ed .v3-ed-type .v3-rte-c {');
    expect(rule).toContain('font-family: var(--font-inter)');
    expect(rule).not.toContain('data-tc-font');
  });
});
