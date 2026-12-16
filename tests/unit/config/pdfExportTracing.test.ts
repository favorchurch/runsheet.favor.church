import fs from 'fs';
import path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const nextConfig = require('../../../next.config.js');
// The matcher Next uses for outputFileTracingIncludes keys (build/collect-build-traces.js).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const picomatch = require('next/dist/compiled/picomatch') as (
  glob: string,
  options: Record<string, unknown>,
) => (route: string) => boolean;

const SRC = path.join(__dirname, '../../../src');
const APP = path.join(SRC, 'app');
const PDF_RENDERER = path.join(SRC, 'lib/runsheetExport');
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  const candidates = [base, ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => path.join(base, 'index' + e))];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile()) ?? null;
}

/** True when the file's static import graph inside src reaches the PDF renderer. */
function reachesPdfRenderer(entry: string): boolean {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.startsWith(PDF_RENDERER + path.sep) && !/fontCoverage|model/.test(path.basename(file))) return true;
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const resolved = resolveImport(file, match[1] ?? match[2]);
      if (resolved) stack.push(resolved);
    }
  }
  return false;
}

function appEntries(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return appEntries(full);
    return /^(page|route)\.(t|j)sx?$/.test(d.name) && !/\.test\./.test(d.name) ? [full] : [];
  });
}

/** The route Next matches include keys against: route groups dropped, no page/route suffix. */
function routeOf(entry: string): string {
  const segments = path.relative(APP, path.dirname(entry)).split(path.sep).filter((s) => s && !/^\(.*\)$/.test(s));
  return '/' + segments.join('/');
}

function includesFor(route: string): string[] {
  const includes: Record<string, string[]> = nextConfig.outputFileTracingIncludes ?? {};
  return Object.entries(includes)
    .filter(([glob]) => picomatch(glob, { dot: true, contains: true })(route))
    .flatMap(([, files]) => files);
}

describe('PDF export file tracing', () => {
  const pdfRoutes = appEntries(APP).filter(reachesPdfRenderer).map(routeOf);

  it('finds the routes that render PDFs', () => {
    expect(pdfRoutes).toEqual(expect.arrayContaining(['/api/runsheet-export/[channelId]', '/services/[channelId]']));
  });

  it.each(pdfRoutes.map((r) => [r]))('%s ships the pdfkit standard fonts and the Noto fonts', (route) => {
    const includes = includesFor(route);
    expect(includes).toEqual(
      expect.arrayContaining([
        './public/fonts/**/*',
        './node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/standard-fonts/**/*',
        './node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/data/**/*',
      ]),
    );
  });
});
