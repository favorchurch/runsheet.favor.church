import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../reference/src');
registerHooks({ resolve(spec, ctx, next) {
  const base = spec.startsWith('@/') ? path.join(src, spec.slice(2)) : spec.startsWith('.') && ctx.parentURL ? path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec) : null;
  if (base) for (const f of [base, base + '.ts', base + '.tsx', base + '/index.ts']) if (existsSync(f) && /\.\w+$/.test(f)) return { url: pathToFileURL(f).href, shortCircuit: true };
  return next(spec, ctx);
} });
