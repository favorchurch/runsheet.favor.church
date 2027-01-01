/**
 * The song backfill (runsheet 251): keys typed in a title become the song's stored key, and a title that
 * names one library song gets that song, in every service from today on. Templates are not read.
 *
 * Run from the repo root (reads .env.local or the environment: ROCK_API_URL, ROCK_API_KEY, the version
 * store, and REDIS_URL so that the live app's locks apply):
 *   TS_NODE_ESM=false pnpm exec ts-node --transpile-only --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
 *     scripts/v3-song-key-backfill.ts --env preview [--first YYYY-MM-DD] [--backup-dir DIR]
 *   ... the same with --apply --list FILE.json writes the list that dry run made.
 *
 * Production takes --env prod with VERCEL_ENV=production, the production store prefix and the live app's
 * REDIS_URL: without it, with a Redis on this machine, or with one whose locks cannot be reached, --apply
 * refuses. Run it from the same commit as the live app, with its REDIS_KEY_PREFIX if it sets one: a coming
 * change (fix/redis-lock-prefix) puts a prefix made from VERCEL_ENV before every lock name.
 * Without --apply it only reads. Files go to .scratch/v3-song-key-backfill/ unless --backup-dir is
 * given. Exit 0 ok, 1 failed or something was left, 2 refused.
 */
/* eslint-disable @typescript-eslint/no-var-requires -- the app's modules load after the loader and the environment are set */
import { loadEnvConfig } from '@next/env';
import Module from 'module';
import { join } from 'path';
import { runSongBackfillCli } from '../src/lib/v3/songs/backfill/cli';
import { nodeCliDeps } from './v3-migrate-templates';

/** Lets the app's server code load in plain Node: its `@/` paths, `server-only`, and Next's page cache. */
function loadOutsideNext(): void {
  const src = join(__dirname, '..', 'src');
  const empty = require.resolve('next/dist/compiled/server-only/empty');
  const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
  const resolve = loader._resolveFilename;
  loader._resolveFilename = function (this: unknown, request: string, ...rest: unknown[]) {
    if (request === 'server-only') return empty;
    return resolve.call(this, request.startsWith('@/') ? join(src, request.slice(2)) : request, ...rest);
  };
  // There is no Next cache here to drop; the live app's own entry expires by itself.
  const nextCache = require('next/cache');
  nextCache.revalidateTag = () => {};
  nextCache.revalidatePath = () => {};
}

const invokedAsCli = /v3-song-key-backfill\.(?:ts|js)$/.test(process.argv[1] || '');
if (invokedAsCli) {
  loadEnvConfig(process.cwd());
  loadOutsideNext();
  runSongBackfillCli(process.argv.slice(2), {
    ...nodeCliDeps(),
    defaultBackupDir: join(process.cwd(), '.scratch', 'v3-song-key-backfill'),
    app: () => require('../src/lib/v3/songs/backfill/app').createBackfillApp(),
  })
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    // An open Redis connection would keep the process alive.
    .finally(() => setTimeout(() => process.exit(), 1000).unref());
}
