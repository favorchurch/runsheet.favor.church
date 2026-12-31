import { describe, expect, it } from '@jest/globals';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The tools have no permission rule and no Rock read of their own. That holds while they reach the website only through
 * the actions its pages call, which check the person themselves, so the sources are read here.
 */
const HERE = path.join(process.cwd(), 'src/mcp/tools');
/** Everything behind the actions: it takes ids unchecked. */
const BEHIND = /['"`][^'"`\n]*\/server-actions\/(?:[^'"`\n]*\/)?(?:internal|store|scope|apply|write)\/[^'"`\n]*['"`]/;
const READS = /\bfetch\b\s*[(.=]|\brock(?:Get|Post|Patch|Put|Delete|Fetch|GetPublic)\s*\(|rockFetch|rockRead/;

const sources = readdirSync(HERE, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .map((file) => ({ file, source: readFileSync(path.join(HERE, file), 'utf8') }));
const breaks = (source: string) => BEHIND.test(source) || READS.test(source);

describe('the sources of the tools', () => {
  it('reach the website through its own actions only, and read nothing from Rock themselves', () => {
    expect(sources.length).toBeGreaterThan(4);
    expect(sources.filter(({ source }) => breaks(source)).map(({ file }) => file)).toEqual([]);
  });

  // The search has to be able to find something, or the test above says nothing.
  it.each([
    "import { readSharedPlanDetails } from '@/server-actions/v3/internal/planCache';",
    "const read = await import('@/server-actions/internal/rockGrowSchedules');",
    "import { resolveViewerScope } from '@/server-actions/v3/roster/leader/scope/leaderScope';",
    'await fetch(address)',
    "rockGet('/Groups')",
  ])('are searched for %s', (line) => {
    expect(breaks(line)).toBe(true);
  });
});
