import fs from 'fs';
import path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('src/v3/styles/tokens.css');
const workspace = read('src/v3/workspace/workspace.css');
const shell = read('src/v3/shell/shell.css');
const services = read('src/v3/services/services.css');
const editor = read('src/v3/editor/editor.css');

/** Motion polish after 2.2.0 (issue 231): values measured against the stamped prototype at 390 and 1440 wide. */
describe('V3 motion polish', () => {
  it('keeps the swipe widths and the hairline in tokens.css, at the rendered values', () => {
    expect(tokens).toMatch(/--hair:\s*1px;/);
    expect(tokens).toMatch(/--swipe-start:\s*88px;/);
    expect(tokens).toMatch(/--swipe-end:\s*160px;/);
    expect(workspace).toMatch(/\.v3-ws-act-start \{[^}]*width: var\(--swipe-start\)/);
    expect(workspace).toMatch(/\.v3-ws-act-end \{[^}]*width: var\(--swipe-end\)/);
    expect(workspace).toMatch(/--ws-hair: var\(--hair\)/);
  });

  it('sizes the swipe icons at the 20 px icon size and sets them 11 px from the top, as stamped', () => {
    expect(workspace).toMatch(/\.v3-ws-act-b \.v3-ic \{[^}]*width: var\(--ic\);[^}]*height: var\(--ic\)/);
    expect(workspace).toMatch(/\.v3-ws-act-b \{[^}]*justify-content: flex-start;[^}]*padding: calc\(var\(--s3\) - var\(--hair\)\) 0 0/);
  });

  it('starts every activity title at 108 px at 390 wide, not only in reordering rows', () => {
    const under600 = workspace.slice(workspace.indexOf('@media (max-width: 599px)'));
    expect(under600).toMatch(/\.v3 \.v3-ws \.v3-act-h \{\s*grid-template-columns: calc\(var\(--time-col\) - var\(--s3\)\) minmax\(0, 1fr\) var\(--ic-l\)/);
  });

  it('keeps the revealed end row identity inside the visible list', () => {
    expect(workspace).toMatch(/\.v3-ws-slide \{[^}]*padding-left: var\(--swipe-reveal-end, 0\)/);
    expect(workspace).toMatch(/\.v3-ws-item\[data-swipe='end'\] \.v3-act-h \{[^}]*grid-template-columns:/);
  });

  it('keeps the wrapped fade-out in shell.css and not in workspace.css', () => {
    expect(shell).toMatch(/\.v3-main\[data-leaving\] > \[data-motion\] > \.v3-ws > :not\(header, \.v3-bk, \.v3-wsbar, \.v3-ws-reading\)/);
    expect(workspace).not.toMatch(/v3-body-out/);
  });

  it('makes the editor More button as tall as the joined segment beside it', () => {
    const more = editor.match(/\.v3 \.v3-fmt-more \{([^}]*)\}/)![1];
    expect(more).toMatch(/min-height: calc\(var\(--touch\) \+ var\(--nudge\)\)/);
    expect(more).toMatch(/min-width: calc\(var\(--touch\) \+ var\(--nudge\)\)/);
  });

  it('spaces Services as stamped: 16 px under the toolbar and above each group, 16 px inside rows at every width', () => {
    expect(services).not.toMatch(/\.v3-svcs-arch \{/);
    expect(services).not.toMatch(/\.v3-svcs-grp \{/);
    expect(services).toMatch(/\.v3-svcs-grp-h \{[^}]*padding: var\(--s4\) 0 var\(--s2\)/);
    expect(services).not.toMatch(/\.v3 \.v3-svcs \{\s*padding-top: var\(--s2\)/);
    // The Services rows and the event cards keep the base 16 px gutter in the wide layouts.
    expect(services).not.toMatch(/\.v3-lrow \{\s*padding: var\(--s3\) var\(--s5\)/);
    expect(services).not.toMatch(/\.v3-evt-row \{\s*padding: var\(--s3\) var\(--s5\)/);
  });
});
