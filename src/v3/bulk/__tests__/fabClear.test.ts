/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

/* Issue 360: the floating View and Aa buttons never cover the last row, its notes or the Bulk edit footer.
   Each stylesheet reserves bottom space under the content, at least as tall as the buttons' offset from the
   bottom, their height and the --fab-clear gap. The values are resolved from the stylesheets, so a smaller
   token or a dropped padding fails here. */

const read = (path: string) => readFileSync(join(__dirname, path), 'utf8');
const tokens = read('../../styles/tokens.css') + read('../bulk.css');
const bulk = read('../bulk.css');
const workspace = read('../../workspace/workspace.css');

/** A px length from a declaration value: var(--token), calc(), + - * and nothing else. */
function px(value: string): number {
  let expr = value.trim();
  for (let guard = 0; guard < 20 && /var\(--[\w-]+\)/.test(expr); guard++) {
    expr = expr.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
      const found = tokens.match(new RegExp(`${name}:\\s*([^;]+);`));
      if (!found) throw new Error(`no token ${name}`);
      return `(${found[1].trim()})`;
    });
  }
  const arithmetic = expr.replace(/calc/g, '').replace(/(\d+(?:\.\d+)?)px/g, '$1');
  if (!/^[\d\s+\-*/().]+$/.test(arithmetic)) throw new Error(`cannot resolve ${value}`);
  return Function(`return (${arithmetic})`)() as number;
}

/** The body of the last rule for a selector at 900 and up (the last "@media (min-width: 900px)" block holding it). */
function declaration(css: string, selector: string, property: string, from = 0): string {
  const at = css.indexOf(selector + ' {', from);
  if (at < 0) throw new Error(`no rule ${selector}`);
  const body = css.slice(at, css.indexOf('}', at));
  const found = body.match(new RegExp(`${property}:\\s*([^;]+);`));
  if (!found) throw new Error(`no ${property} in ${selector}`);
  return found[1];
}

const desktop = bulk.indexOf('@media (min-width: 900px)');

describe('floating buttons keep clear of the content (issue 360)', () => {
  it('has a visible gap token', () => {
    expect(px('var(--fab-clear)')).toBeGreaterThanOrEqual(8);
  });

  it('Bulk edit at 900 and up reserves the View and Aa line under the footer copy', () => {
    const buttonBottom = px(declaration(bulk, '.v3 .v3-ws-bulk .v3-ws-fab', 'bottom', desktop));
    const footerPadding = declaration(bulk, '.v3 .v3-bk-foot', 'padding', desktop).trim();
    const bottomPad = footerPadding.replace(/^var\(--s3\) var\(--s4\) /, '');
    expect(bottomPad).not.toBe(footerPadding);
    expect(px(bottomPad)).toBeGreaterThanOrEqual(buttonBottom + px('var(--touch)') + px('var(--fab-clear)'));
  });

  it('the Timeline end reserves the button line under the last row at every width', () => {
    const endPadding = declaration(workspace, '.v3 .v3-ws-end', 'padding');
    const bottomPad = endPadding.replace(/^var\(--s3\) var\(--s5\) /, '');
    expect(bottomPad).not.toBe(endPadding);
    const desktopOffset = px('var(--s5)');
    expect(px(bottomPad)).toBeGreaterThanOrEqual(desktopOffset + px('var(--touch)') + px('var(--fab-clear)'));
  });

  it('Bulk edit under 900 keeps the footer clear of the buttons that sit above the tab bar', () => {
    const phonePad = declaration(bulk, '.v3 .v3-bk-foot', 'padding').trim().replace(/^var\(--s3\) var\(--s4\) /, '');
    expect(px(phonePad)).toBeGreaterThanOrEqual(px('var(--s3)') + px('var(--touch)') + px('var(--fab-clear)'));
  });
});
