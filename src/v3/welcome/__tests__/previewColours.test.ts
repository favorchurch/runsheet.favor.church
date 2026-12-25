import fs from 'fs';
import path from 'path';

const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('styles/tokens.css');
const welcome = read('welcome/welcome.css');

/** The custom properties of every top-level rule whose selector is exactly `selector`. */
function declarations(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blocks = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g'))];
  return Object.fromEntries(blocks.flatMap(([, body]) => [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])));
}

const root = declarations(tokens, ':root');
const used = { green: root, classic: { ...root, ...declarations(tokens, "html[data-look='classic']") } };

/** Every colour token the preview's own rules read. */
const readByPreview = [...welcome.matchAll(/\.v3 \.wl-pv[\w-]*(?: [a-z]+)?(?: \.wl-pv[\w-]*(?: [a-z]+)?)? \{([^}]*)\}/g)]
  .flatMap(([, body]) => [...body.matchAll(/(?:^|;)\s*(?:background|color|border-bottom):[^;]*var\((--[\w-]+)\)/g)].map((match) => match[1]));

// jsdom computes no calc(); the browser test measures the same line.
describe('welcome sample line', () => {
  it('is the runsheet text token scaled by the chosen size', () => {
    const rule = welcome.match(/(?:^|\n)\.v3 \.wl-sample \{([^}]*)\}/)?.[1];
    expect(rule).toContain('font-size: calc(var(--tc-b) * var(--wl-k, 1));');
  });
});

describe('welcome preview colours (D2)', () => {
  it('reads the colours of a runsheet, and finds them', () => {
    expect([...new Set(readByPreview)].sort()).toEqual(['--accent', '--bg', '--ink', '--muted', '--nav-bg', '--nav-ink', '--rule', '--rule-2', '--sunk', '--surface']);
  });

  it.each(['green', 'classic'] as const)('gives the %s preview every one of them as that look uses it, whichever look is on', (look) => {
    const mapped = declarations(welcome, `.v3 .wl-pv[data-pv='${look}']`);
    for (const token of new Set(readByPreview)) {
      const preview = `--wl-${look}-${token.slice(2)}`;
      expect(mapped[token]).toBe(`var(${preview})`);
      expect([preview, root[preview]]).toEqual([preview, used[look][token]]);
    }
  });

  it('holds no colour of its own', () => {
    expect(welcome).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});
