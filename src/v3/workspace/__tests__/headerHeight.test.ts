/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

/* F17: at 900 and up the workspace header row is one explicit height whatever its controls are
   (the Timeline / Bulk edit switch, Finish, Edit, the sync chip), so the rule under it never moves. */

const css = readFileSync(join(__dirname, '../workspace.css'), 'utf8');

/** Every declaration block for a selector inside a "@media (min-width: 900px)" query. */
function rulesAt900(selector: string): string[] {
  const out: string[] = [];
  for (const media of css.matchAll(/@media \(min-width: 900px\) \{([\s\S]*?)\n\}/g)) {
    for (const rule of media[1].matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (rule[1].trim() === selector) out.push(rule[2]);
    }
  }
  return out;
}

describe('workspace header height at 900 and up (F17)', () => {
  it('gives the header row an explicit height, not one that follows its controls', () => {
    const rules = rulesAt900('.v3 .v3-ws-top .v3-svc-bar');
    expect(rules.some((body) => /(^|[\s;])height:\s*calc\(/.test(body) && /box-sizing:\s*border-box/.test(body))).toBe(true);
  });

  it('gives the workspace bar its own explicit height', () => {
    const rules = rulesAt900('.v3 .v3-wsbar');
    expect(rules.some((body) => /(^|[\s;])height:\s*calc\(/.test(body))).toBe(true);
  });
});
