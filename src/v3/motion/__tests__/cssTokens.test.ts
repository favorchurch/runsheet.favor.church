import fs from 'fs';
import path from 'path';
import type { MotionMode } from '../mode';
import { motionCssVariables } from '../tokens';

const css = fs.readFileSync(path.resolve(__dirname, '../../styles/tokens.css'), 'utf8');

/** Custom properties declared inside the first rule with this selector. */
function declarations(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/(--m-[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

describe('tokens.css motion variables stay in step with the module', () => {
  const base = declarations(':root');

  it('declares the expressive tokens in :root', () => {
    expect(base).toEqual(motionCssVariables('expressive'));
  });

  it.each(['calm', 'reduced'] as MotionMode[])('overrides only what differs for %s under [data-motion]', (mode) => {
    const expected = motionCssVariables(mode);
    expect({ ...base, ...declarations(`[data-motion='${mode}']`) }).toEqual(expected);
  });

  it('calm overrides the spatial springs and nothing else', () => {
    const keys = Object.keys(declarations("[data-motion='calm']"));
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((key) => key.startsWith('--m-spatial'))).toBe(true);
  });
});
