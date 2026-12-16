/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

/* S2: no row tint for a remote change and no row press/hover colour. Guards the shared stylesheet. */

const css = readFileSync(join(__dirname, '../../styles/v3.css'), 'utf8');

describe('activity row colour (S2)', () => {
  it('has no flash rule or keyframe that animates a row background', () => {
    expect(css).not.toMatch(/v3-flash/);
  });

  it('does not transition the activity row header background', () => {
    const rule = css.match(/\.v3-act-h\s*\{[^}]*\}/);
    expect(rule).not.toBeNull();
    expect(rule![0]).not.toMatch(/transition/);
  });
});
