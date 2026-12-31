import fs from 'fs';
import path from 'path';

/**
 * The offline shell can only use stylesheets its own HTML names: the service worker caches those, and
 * a stylesheet loaded on demand online is a chunk there is no network to fetch offline. Every sheet the
 * offline workspace loads on demand must therefore be imported by the /offline page itself.
 */
const ROOT = path.resolve(__dirname, '../../../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** CSS files a module imports, as '@/...' paths. */
function cssImports(rel: string): string[] {
  const dir = path.dirname(rel);
  return [...read(rel).matchAll(/^import '([^']+\.css)';/gm)].map(([, spec]) =>
    spec.startsWith('@/') ? spec : '@/' + path.posix.join(dir.replace(/^src\//, ''), spec),
  );
}

describe('offline shell styles', () => {
  const page = cssImports('src/app/(v3)/offline/page.tsx');

  it.each(['src/v3/editor/styles.ts', 'src/v3/offline/styles.ts'])('imports every stylesheet %s loads on demand', (rel) => {
    const needed = cssImports(rel);
    expect(needed.length).toBeGreaterThan(0);
    expect(page).toEqual(expect.arrayContaining(needed));
  });

  it('is what the offline workspace loads on demand', () => {
    const loadedBy = (rel: string) => [...read(rel).matchAll(/import\('([^']+)'\)/g)].map(([, spec]) => spec);
    expect(loadedBy('src/v3/offline/OfflineWorkspace.tsx')).toEqual(['./styles']);
    expect(read('src/v3/offline/OfflineWorkspace.tsx')).toContain("from '@/v3/editor/useStyledLayout'");
    expect(loadedBy('src/v3/editor/useStyledLayout.ts')).toEqual(['./styles']);
  });
});
