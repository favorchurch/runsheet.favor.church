/**
 * The head of a song's window (issue 669), read from the stylesheets: deep green on a white body, readable in
 * both looks, and only in Songs.
 */
import fs from 'fs';
import path from 'path';

const V3 = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(V3, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const library = read('songs/library.css');
const tokens = read('styles/tokens.css');

/** The declarations of the first rule written for `selector` alone. */
function declarations(css: string, selector: string): Record<string, string> {
  const at = css.indexOf(`${selector} {`);
  expect(at).toBeGreaterThanOrEqual(0);
  const block = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  return Object.fromEntries(Array.from(block.matchAll(/([\w-]+):\s*([^;]+);/g), ([, name, value]) => [name, value.trim()]));
}

const green = declarations(tokens, ':root');
const classic = { ...green, ...declarations(tokens, "html[data-look='classic']") };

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

// From 900 px only: under it the song is a page, with the page's own bar.
const fromWindow = library.slice(library.indexOf('@media (min-width: 900px) {\n  .v3 .sg-body'));
const head = declarations(fromWindow, '.v3 .sg-pane .v3-sheet-h');

it('is deep green, with the words of the navigation, on a white body', () => {
  expect(head).toMatchObject({
    background: 'var(--nav-bg)',
    color: 'var(--nav-ink)',
    '--ink': 'var(--nav-ink)',
    '--muted': 'var(--nav-muted)',
    '--sunk': 'var(--nav-cur)',
    '--focus': 'var(--focus-on-dark)',
  });
  expect(declarations(fromWindow, '.v3 .sg-pane').background).toBe('var(--surface)');
  expect(declarations(fromWindow, '.v3 .sg-pane .v3-sheet-h :focus-visible')['outline-color']).toBe('var(--focus-on-dark)');
});

it.each([['green', green], ['classic', classic]])('is readable in the %s look', (_, look) => {
  const on = (name: string, ground: string) => contrast(look[name], look[ground]);
  expect(on('--nav-ink', '--nav-bg')).toBeGreaterThanOrEqual(4.5);
  expect(on('--nav-muted', '--nav-bg')).toBeGreaterThanOrEqual(4.5);
  // the close control under the mouse
  expect(on('--nav-ink', '--nav-cur')).toBeGreaterThanOrEqual(4.5);
  expect(on('--focus-on-dark', '--nav-bg')).toBeGreaterThanOrEqual(3);
});

it('leaves the head of every other dialog light', () => {
  expect(declarations(read('styles/v3.css'), '.v3-sheet-h')).not.toHaveProperty('background');
  for (const [, selector] of library.matchAll(/([^{}]*\.v3-sheet-h[^{}]*)\{/g)) expect(selector).toContain('.sg-pane');
});
