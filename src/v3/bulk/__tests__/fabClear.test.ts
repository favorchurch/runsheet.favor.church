/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

/* Issue 360: the floating View and Aa buttons never cover the last row, its notes or the Bulk edit footer.
   Each stylesheet reserves bottom space under the content, at least as tall as the buttons' offset from the
   bottom, their height and the --fab-clear gap. The values are resolved from the stylesheets, so a smaller
   token or a dropped padding fails here.
   Issue 502: at 900 and up the Bulk edit bar is one 69 px line at the window bottom, and the table keeps its rows
   to that line.
   Issue 507: at 900 and up the View and Aa buttons sit inside that line, at its right end. The bar reserves that
   room in its right padding, so the table needs no room under its last row, and the table carries no margin: the
   table's zoom would scale a margin but not the buttons. */

const read = (path: string) => readFileSync(join(__dirname, path), 'utf8');
const tokens = read('../../styles/tokens.css') + read('../bulk.css');
const bulk = read('../bulk.css');
const typeControls = read('../../type-controls/type-controls.css');
const workspace = read('../../workspace/workspace.css');
const v3Css = read('../../styles/v3.css');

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

/** The text of a rule's block, from its selector to its closing brace. */
function ruleBody(css: string, selector: string, from = 0): string {
  const at = css.indexOf(selector + ' {', from);
  if (at < 0) throw new Error(`no rule ${selector}`);
  return css.slice(at, css.indexOf('}', at));
}

/** Splits at a separator outside parentheses and brackets, so a :has() list stays whole. */
function splitTop(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (depth === 0 && separator.test(ch)) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** The z-index rules of a stylesheet whose subject (the last compound of a selector) names one of the classes. */
function zIndexRules(css: string, classes: string[]): { selector: string; z: string }[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: { selector: string; z: string }[] = [];
  for (const [, selector, body] of Array.from(clean.matchAll(/([^{}]+)\{([^{}]*)\}/g))) {
    const z = body.match(/(?:^|[\s;])z-index\s*:\s*([^;]+);/);
    if (!z) continue;
    const subjects = splitTop(selector, /,/).map((part) => splitTop(part, /\s/).pop() ?? '');
    if (subjects.some((subject) => classes.some((name) => subject.includes(name)))) {
      rules.push({ selector: selector.trim(), z: z[1].trim() });
    }
  }
  return rules;
}

const desktop = bulk.indexOf('@media (min-width: 900px)');

describe('floating buttons keep clear of the content (issue 360)', () => {
  it('has a visible gap token', () => {
    expect(px('var(--fab-clear)')).toBeGreaterThanOrEqual(8);
  });

  it('Bulk edit at 900 and up keeps the bar one 69 px line at the window bottom, its items on that line (issues 360, 502)', () => {
    const oneLine = px('var(--touch)') + px('var(--s3)') * 2 + px('var(--v3-bk-hair)');
    const barHeight = px(declaration(bulk, '.v3 .v3-bk-foot', 'min-height', desktop));
    expect(barHeight).toBe(oneLine);
    expect(declaration(bulk, '.v3 .v3-bk-foot', 'flex-wrap', desktop).trim()).toBe('nowrap');
    expect(declaration(bulk, '.v3 .v3-bk-foot', 'align-items', desktop).trim()).toBe('center');
    expect(declaration(bulk, '.v3 .v3-bk-wrap', 'display', desktop).trim()).toBe('flex');
    expect(declaration(bulk, '.v3 .v3-bk-wrap', 'flex-direction', desktop).trim()).toBe('column');
    expect(declaration(bulk, '.v3 .v3-bk-foot', 'margin-top', desktop).trim()).toBe('auto');
    const gridAt = bulk.indexOf('.v3 .v3-bk-grid {', desktop);
    const gridBody = gridAt < 0 ? '' : bulk.slice(gridAt, bulk.indexOf('}', gridAt));
    // The table must not carry a margin: the zoom would scale it and not the buttons.
    expect(/margin(-bottom)?\s*:/.test(gridBody)).toBe(false);
  });

  it('Bulk edit at 900 and up has no room under the last row: the bar follows the table directly (issue 507)', () => {
    const wrapBody = ruleBody(bulk, '.v3 .v3-bk-wrap', desktop);
    expect(/row-gap\s*:/.test(wrapBody)).toBe(false);
  });

  it('Bulk edit at 900 and up: the bar reserves its right padding for the View and Aa buttons (issue 507)', () => {
    const reserved = px(declaration(bulk, '.v3 .v3-bk-foot', 'padding-right', desktop));
    const viewRight = px(declaration(bulk, '.v3 .v3-ws-bulk .v3-ws-fab', 'right', desktop));
    // The View button, its 44 px and the bar's gap before the buttons all fit in the padding.
    expect(reserved).toBeGreaterThanOrEqual(viewRight + px('var(--touch)') + px('var(--s4)'));
  });

  it('Bulk edit at 900 and up: the View and Aa buttons sit inside the bar line, 44 px high (issue 507)', () => {
    const oneLine = px('var(--touch)') + px('var(--s3)') * 2 + px('var(--v3-bk-hair)');
    const viewBottom = px(declaration(bulk, '.v3 .v3-ws-bulk .v3-ws-fab', 'bottom', desktop));
    expect(viewBottom).toBe(px('var(--s3)'));
    expect(viewBottom + px('var(--touch)')).toBeLessThanOrEqual(oneLine);
    expect(declaration(bulk, '.v3 .v3-ws-bulk .v3-ws-fab', 'left', desktop).trim()).toBe('auto');
    const aaBottom = px(declaration(typeControls, '.v3 .v3-ws-bulk .tc-float', 'bottom'));
    const aaRight = px(declaration(typeControls, '.v3 .v3-ws-bulk .tc-float', 'right'));
    expect(aaBottom).toBe(viewBottom);
    expect(aaRight).toBe(px('var(--s4)'));
    // The View button sits left of Aa, with the bar's 8 px gap between them.
    const viewRight = px(declaration(bulk, '.v3 .v3-ws-bulk .v3-ws-fab', 'right', desktop));
    expect(viewRight).toBe(aaRight + px('var(--touch)') + px('var(--s2)'));
  });

  it('Bulk edit at 900 and up: a message sits above the bar line wherever it is drawn, the update prompt included (issues 507, A1)', () => {
    const oneLine = px('var(--touch)') + px('var(--s3)') * 2 + px('var(--v3-bk-hair)');
    const toastBottom = px(declaration(bulk, '.v3:has(.v3-ws-bulk) .v3-toast', 'bottom', desktop));
    expect(toastBottom).toBeGreaterThanOrEqual(oneLine);
    expect(bulk).not.toContain('.v3 .v3-ws-bulk .v3-toast');
  });

  it('Bulk edit at 900 and up: while the View menu or the Aa sheet is open, a message lies under --z-fab, so the control lies above it (issues 507, A2)', () => {
    const selector = ".v3:has(.v3-ws-bulk .v3-ws-fab [aria-expanded='true'], .v3-ws-bulk .tc-float[data-open]) .v3-toast";
    expect(px(declaration(bulk, selector, 'z-index', desktop))).toBe(px('var(--z-fab)') - 1);
  });

  it('the message is back at --z-toast once the View menu or the Aa sheet closes (issue 507, A2)', () => {
    expect(px(declaration(v3Css, '.v3-toast', 'z-index'))).toBe(px('var(--z-toast)'));
  });

  it('Bulk edit at 900 and up: no rule raises the View or Aa control, so it stays at --z-fab and passes nothing between --z-fab and the scrim (issues 507, A2)', () => {
    const fabZ = px('var(--z-fab)');
    const found = [
      ...zIndexRules(bulk, ['.v3-ws-fab', '.tc-float']),
      ...zIndexRules(typeControls, ['.v3-ws-fab', '.tc-float']),
      ...zIndexRules(v3Css, ['.v3-ws-fab', '.tc-float']),
    ];
    expect(found.length).toBeGreaterThan(0);
    for (const rule of found) expect(px(rule.z)).toBeLessThanOrEqual(fabZ);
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
