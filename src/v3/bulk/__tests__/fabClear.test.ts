/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

/* Issue 360: the floating View and Aa buttons never cover the last row, its notes or the Bulk edit footer.
   Each stylesheet reserves bottom space under the content, at least as tall as the buttons' offset from the
   bottom, their height and the --fab-clear gap. The values are resolved from the stylesheets, so a smaller
   token or a dropped padding fails here.
   Issue 502: at 900 and up the Bulk edit bar is one 69 px line at the window bottom, the buttons sit 16 px above it,
   and the room for them (that 16 px, the button and the gap) is the row gap of the frame, between the table and the
   bar. The table carries no margin: the table's zoom would scale a margin but not the buttons (issue 502, A2). The
   bar sits on the window bottom at any table length, from the footer's auto top margin. */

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

  it('Bulk edit at 900 and up keeps the bar one line high, its items on that line, and the room above it holds the View and Aa line (issues 360, 502)', () => {
    const buttonBottom = px(declaration(bulk, '.v3 .v3-ws-bulk .v3-ws-fab', 'bottom', desktop));
    const oneLine = px('var(--touch)') + px('var(--s3)') * 2 + px('var(--v3-bk-hair)');
    const barHeight = px(declaration(bulk, '.v3 .v3-bk-foot', 'min-height', desktop));
    expect(barHeight).toBe(oneLine);
    expect(declaration(bulk, '.v3 .v3-bk-foot', 'flex-wrap', desktop).trim()).toBe('nowrap');
    expect(declaration(bulk, '.v3 .v3-bk-foot', 'align-items', desktop).trim()).toBe('center');
    expect(declaration(bulk, '.v3 .v3-bk-wrap', 'display', desktop).trim()).toBe('flex');
    expect(declaration(bulk, '.v3 .v3-bk-wrap', 'flex-direction', desktop).trim()).toBe('column');
    expect(declaration(bulk, '.v3 .v3-bk-foot', 'margin-top', desktop).trim()).toBe('auto');
    const room = px(declaration(bulk, '.v3 .v3-bk-wrap', 'row-gap', desktop));
    expect(room).toBeGreaterThanOrEqual(buttonBottom - barHeight + px('var(--touch)') + px('var(--fab-clear)'));
    const gridAt = bulk.indexOf('.v3 .v3-bk-grid {', desktop);
    const gridBody = gridAt < 0 ? '' : bulk.slice(gridAt, bulk.indexOf('}', gridAt));
    // The table must not carry a margin: the zoom would scale it and not the buttons.
    expect(/margin(-bottom)?\s*:/.test(gridBody)).toBe(false);
  });

  it('the arrow keys scroll the selected cell above the one-line bar (issue 502)', () => {
    const oneLine = px('var(--touch)') + px('var(--s3)') * 2 + px('var(--v3-bk-hair)');
    expect(px(declaration(bulk, '.v3 .v3-bk-wrap', 'scroll-padding-bottom', desktop))).toBe(oneLine);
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
