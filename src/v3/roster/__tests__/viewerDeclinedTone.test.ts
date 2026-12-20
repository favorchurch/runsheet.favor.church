import { readFileSync } from 'node:fs';
import path from 'node:path';

/*
 * A declined person on the Team grid reads quiet, never red (SPEC 2, ACCEPT 3). The Declined tag
 * keeps the shipped leader tag class, so its tone comes from viewer.css. jsdom does not load the
 * sheet, so this reads the rule itself.
 */
const css = readFileSync(path.join(process.cwd(), 'src/v3/roster/viewer/viewer.css'), 'utf8');

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`viewer.css has no rule for ${selector}`);
  return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
}

describe('muted Declined entries', () => {
  it('colours the Declined tag with --muted and never a red token', () => {
    const tag = rule('.v3 .pv-declined .v3-tag');
    expect(tag).toMatch(/color:\s*var\(--muted\)/);
    expect(tag).not.toMatch(/--bad|red/);
  });

  it('greys and fades a declined photo or initials', () => {
    const avatar = rule('.v3 .pv-declined .pv-av');
    expect(avatar).toMatch(/opacity:\s*0\.55/);
    expect(avatar).toMatch(/grayscale\(1\)/);
  });

  it('keeps a declined name under Open muted as well', () => {
    expect(rule('.v3 .pv-declined .pv-name')).toMatch(/color:\s*var\(--muted\)/);
  });
});
