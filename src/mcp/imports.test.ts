import { describe, expect, it } from '@jest/globals';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The tools have no permission rule and no Rock read of their own. That holds while all they call on the server are the
 * website's own actions, which check the person themselves. Those files start with 'use server'; everything behind them
 * takes ids unchecked. So the sources are read here.
 */
const ROOT = process.cwd();
const HERE = path.join(ROOT, 'src/mcp/tools');
const READS = /\bfetch\b\s*[(.=]|\brock(?:Get|Post|Patch|Put|Delete|Fetch|GetPublic)\s*\(|rockFetch|rockRead/;

/** The modules of server-actions a source names, in an import, a re-export, `import()` or `require()`. Types are no call. */
const modules = (source: string): string[] =>
  [...source.replace(/import type [^;]+;/g, '').matchAll(/['"`]@\/(server-actions\/[^'"`\n]+|auth0-hooks\/[^'"`\n]+)['"`]/g)].map(([, name]) => name);

function isAction(name: string): boolean {
  const file = ['.ts', '.tsx', '/index.ts'].map((end) => path.join(ROOT, 'src', name + end)).find(existsSync);
  return file !== undefined && /^\s*['"]use server['"]/.test(readFileSync(file, 'utf8'));
}

const breaks = (source: string): boolean => READS.test(source) || modules(source).some((name) => !isAction(name));

const sources = readdirSync(HERE, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .map((file) => ({ file, source: readFileSync(path.join(HERE, file), 'utf8') }));

describe('the sources of the tools', () => {
  it('call only the website’s own actions, and read nothing from Rock themselves', () => {
    expect(sources.length).toBeGreaterThan(4);
    expect(sources.flatMap(({ source }) => modules(source)).length).toBeGreaterThan(4);
    expect(sources.filter(({ source }) => breaks(source)).map(({ file }) => file)).toEqual([]);
  });

  // The search has to be able to find something, or the test above says nothing.
  it.each([
    "import { readSharedPlanDetails } from '@/server-actions/v3/internal/planCache';",
    "const read = await import('@/server-actions/internal/rockGrowSchedules');",
    "import { resolveViewerScope } from '@/server-actions/v3/roster/viewer/viewerScope';",
    "import { gateApplyPair } from '@/server-actions/v3/apply/liveService';",
    'await fetch(address)',
    "rockGet('/Groups')",
  ])('are searched for %s', (line) => {
    expect(breaks(line)).toBe(true);
  });

  it('lets an action of the website through', () => {
    expect(breaks("import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';")).toBe(false);
  });
});
