import { readFileSync } from 'fs';
import { join } from 'path';

type Decl = [prop: string, value: string];
type Rule = { selector: string; conditional: boolean; decls: Decl[] };
type AxisValue = { value: string; conditional: boolean };

/** The scroll box's own selector: its class ends the selector, with any attribute, pseudo-class or class after it. */
const SCROLL_BOX = /\.v3-cmp-xs(?![\w-])[^\s>+~]*$/;

/** True when a selector list names the scroll box. Quoted strings are blanked first, so a space, comma or combinator inside an attribute value does not split it. */
function isScrollBox(selectorList: string): boolean {
  const unquoted = selectorList.replace(/"[^"]*"|'[^']*'/g, '""');
  return unquoted.split(',').some((s) => SCROLL_BOX.test(s.trim()));
}

function declarations(body: string): Decl[] {
  return body.split(';').flatMap((decl): Decl[] => {
    const colon = decl.indexOf(':');
    if (colon < 0) return [];
    return [[decl.slice(0, colon).trim().toLowerCase(), decl.slice(colon + 1).replace(/!important/i, '').trim().toLowerCase()]];
  });
}

/** Every style rule in the sheet, comments removed. `conditional` is set when an @media (or other at-rule) wraps it. */
function rules(css: string): Rule[] {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const open: string[] = [];
  const out: Rule[] = [];
  for (const [, text, brace] of bare.matchAll(/([^{}]*)([{}])/g)) {
    if (brace === '{') {
      open.push(text.trim());
      continue;
    }
    const selector = open.pop() ?? '';
    if (selector.startsWith('@')) continue;
    out.push({ selector, conditional: open.some((prelude) => prelude.startsWith('@')), decls: declarations(text) });
  }
  return out;
}

/** The value each rule for the scroll box gives one axis, from its longhand or its overflow shorthand. Last declaration in a rule wins. */
function axisValues(css: string, axis: 'x' | 'y'): AxisValue[] {
  return rules(css)
    .filter((rule) => isScrollBox(rule.selector))
    .flatMap(({ decls, conditional }): AxisValue[] => {
      const values = decls.flatMap(([prop, value]): string[] => {
        if (prop === `overflow-${axis}`) return [value];
        if (prop !== 'overflow') return [];
        const [x, y = x] = value.split(/\s+/);
        return [axis === 'x' ? x : y];
      });
      return values.length ? [{ value: values[values.length - 1], conditional }] : [];
    });
}

/** True when the vertical direction cannot scroll in any rule, and an unconditional rule sets it to hidden or clip. */
function lockedVertically(css: string): boolean {
  const locked = (y: AxisValue) => y.value === 'hidden' || y.value === 'clip';
  const ys = axisValues(css, 'y');
  return ys.some((y) => !y.conditional && locked(y)) && ys.every(locked);
}

describe('compare scroll box (.v3-cmp-xs) scrolls sideways only', () => {
  const css = readFileSync(join(__dirname, '../actions.css'), 'utf8');

  it('sets overflow-y to hidden and keeps overflow-x auto in actions.css', () => {
    expect(axisValues(css, 'y').map((y) => y.value)).toEqual(['hidden']);
    expect(axisValues(css, 'x').map((x) => x.value)).toEqual(['auto']);
    expect(lockedVertically(css)).toBe(true);
  });

  it.each([
    ['no overflow-y at all', '.v3 .v3-cmp-xs { overflow-x: auto; }'],
    ['overflow-y auto', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: auto; }'],
    ['overflow-y scroll', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: scroll; }'],
    ['shorthand overflow: auto', '.v3 .v3-cmp-xs { overflow: auto; }'],
    ['shorthand overflow: hidden auto', '.v3 .v3-cmp-xs { overflow: hidden auto; }'],
    ['a later rule re-opening y', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n.v3 .v3-cmp-t .v3-cmp-xs { overflow: auto; }'],
    ['an attribute rule re-opening y', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n.v3 .v3-cmp-xs[data-on] { overflow-y: auto; }'],
    ['a pseudo-class rule re-opening y', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n.v3 .v3-cmp-xs:focus-within { overflow: auto; }'],
    ['a shorthand that sets y after a hidden longhand in the same rule', '.v3 .v3-cmp-xs { overflow-y: hidden; overflow: auto; }'],
    ['an attribute value with a space re-opening y', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n.v3 .v3-cmp-xs[data-label="two words"] { overflow-y: auto; }'],
    ['an attribute value with a comma and a combinator re-opening y', `.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n.v3 .v3-cmp-xs[data-label='a, > b'] { overflow-y: scroll; }`],
    ['hidden only inside @media, phones unset', '.v3 .v3-cmp-xs { overflow-x: auto; }\n@media (min-width: 900px) { .v3 .v3-cmp-xs { overflow-y: hidden; } }'],
  ])('fails when %s', (_name, sheet) => {
    expect(lockedVertically(sheet)).toBe(false);
  });

  it.each([
    ['the shorthand with y hidden', '.v3 .v3-cmp-xs { overflow: auto hidden; }'],
    ['a shorthand before a hidden longhand in the same rule', '.v3 .v3-cmp-xs { overflow: auto; overflow-y: hidden; }'],
    ['hidden in @media on top of the unconditional rule', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n@media (min-width: 900px) { .v3 .v3-cmp-xs { overflow-y: hidden; } }'],
    ['a descendant of the box scrolling', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n.v3 .v3-cmp-xs table { overflow-y: auto; }'],
    ['a different class with a longer name', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n.v3 .v3-cmp-xs-other { overflow-y: auto; }'],
    ['an attribute value with a space that keeps y hidden', '.v3 .v3-cmp-xs { overflow-x: auto; overflow-y: hidden; }\n.v3 .v3-cmp-xs[data-label="two words"] { overflow-y: hidden; }'],
  ])('passes with %s', (_name, sheet) => {
    expect(lockedVertically(sheet)).toBe(true);
  });
});
