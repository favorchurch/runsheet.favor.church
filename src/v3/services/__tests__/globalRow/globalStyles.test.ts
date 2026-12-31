/**
 * Issue 543 C: the dark ground and the mark, read from the stylesheets: the new colour has a name, every
 * text colour on the ground has a contrast of 4.5 or more in both looks, and the styles are loaded.
 */
import fs from 'fs';
import path from 'path';

const V3 = path.resolve(__dirname, '../../..');
const read = (file: string) => fs.readFileSync(path.join(V3, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('styles/tokens.css');
const mark = read('global-mark/global-mark.css');

/** The declarations of the first rule written for `selector` alone. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
}
const declarations = (block: string) =>
  Object.fromEntries(block.split(';').map((line) => line.split(':').map((part) => part.trim())).filter((pair) => pair.length === 2));

const green = declarations(tokens.slice(tokens.indexOf(':root {') + 7, tokens.indexOf('}', tokens.indexOf(':root {'))));
const classic = { ...green, ...declarations(rule(tokens.slice(tokens.indexOf('html[data-look=')), "html[data-look='classic']")) };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

describe('the dark ground of a Global row and card', () => {
  const ground = declarations(rule(mark, '.v3 .v3-gm-ground'));
  const value = (look: Record<string, string>, name: string) => look[/var\((--[\w-]+)\)/.exec(ground[name])![1]];

  it('names the one new colour in tokens.css', () => {
    expect(green['--accent-on-dark']).toBe('#ff9a5c');
    expect(ground['--accent-text']).toBe('var(--accent-on-dark)');
  });

  it.each([['green', green], ['classic', classic]])('keeps text at 4.5 or more in %s, pressed over too', (_, look) => {
    expect(value(look, 'background')).toBe(look['--nav-bg']);
    for (const ink of ['color', '--muted', '--accent-text', '--warn']) {
      expect(contrast(value(look, ink), value(look, 'background'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(value(look, ink), value(look, '--sunk'))).toBeGreaterThanOrEqual(4.5);
    }
    // The mark, light on the ground and dark off it.
    expect(contrast(look['--nav-ink'], look['--nav-bg'])).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the Live badge in the light ground’s orange', () => {
    expect(read('home/home-day.css')).toMatch(/\.v3 \.v3-gm-ground \.v3-hd-live \{\s*color: var\(--accent-text-on-soft\);/);
    expect(tokens).toMatch(/--accent-text-on-soft: var\(--accent-text\);/);
    expect(contrast(green['--accent-text'], green['--accent-soft'])).toBeGreaterThanOrEqual(4.5);
  });

  it('is loaded by tokens.css, before its first rule, and each file is there', () => {
    const imports = ['../global-mark/global-mark.css', '../services/globalRow/globalRow.css'];
    for (const file of imports) {
      expect(tokens.indexOf(`@import '${file}';`)).toBeGreaterThanOrEqual(0);
      expect(tokens.indexOf(`@import '${file}';`)).toBeLessThan(tokens.indexOf('{'));
      expect(fs.existsSync(path.join(V3, 'styles', file))).toBe(true);
    }
  });
});
