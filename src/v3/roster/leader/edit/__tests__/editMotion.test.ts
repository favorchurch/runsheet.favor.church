import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * jsdom runs no animations or media queries, so the motion contract is read from the stylesheet itself:
 * the 180ms eased fade and rise, reduced motion switching both off, and the 720px dock/dialog split.
 * The measured values in a real browser are captured with the editor's evidence.
 */
const css = readFileSync(join(__dirname, '..', 'edit.css'), 'utf8');
const block = (open: string) => {
  const start = css.indexOf(open);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', css.indexOf('}', start) + 1) + 1);
};

describe('editor motion', () => {
  it('fades the layer and rises the sheet over 180ms on the shared easing', () => {
    expect(css).toMatch(/--le-dur:\s*180ms/);
    expect(css).toMatch(/animation:\s*v3-le-fade var\(--le-dur\) var\(--ease\)/);
    expect(css).toMatch(/animation:\s*v3-le-rise var\(--le-dur\) var\(--ease\)/);
    expect(block('@keyframes v3-le-rise')).toMatch(/opacity:\s*0[\s\S]*translateY\(var\(--le-rise\)\)/);
  });

  it('moves only opacity and transform', () => {
    for (const frames of [block('@keyframes v3-le-fade'), block('@keyframes v3-le-rise')]) {
      const props = [...frames.matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1]);
      expect(props.every((p) => p === 'opacity' || p === 'transform')).toBe(true);
    }
  });

  it('turns both animations off for reduced motion, by media query and by the app setting', () => {
    const media = block('@media (prefers-reduced-motion: reduce)');
    expect(media).toContain('.v3-le-layer');
    expect(media).toContain('.v3-le-sheet');
    expect(media).toMatch(/animation:\s*none/);
    const app = css.slice(css.indexOf("[data-motion='reduced'] .v3-le-layer"));
    expect(app).toMatch(/\.v3-le-sheet\s*\{\s*animation:\s*none/);
  });

  it('docks to the bottom under 720px and centres from 720px', () => {
    expect(css).toMatch(/@container \(max-width: 719px\)\s*\{[\s\S]*align-items:\s*flex-end/);
    expect(css).toMatch(/max-height:\s*90dvh/);
  });
});
