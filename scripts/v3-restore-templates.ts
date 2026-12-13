/**
 * Reverses scripts/v3-migrate-templates.ts from its JSON backup: puts every backed-up template channel's attribute values back and removes the template attributes the migration created when no channel still uses them. Validates the backup (env, host, campus, channel ids, attribute GUIDs) before any write and writes its own pre-restore backup.
 *
 * Run from the repo root (reads ROCK_API_URL / ROCK_API_KEY from .env.local):
 *   TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
 *     scripts/v3-restore-templates.ts --env preview --backup <file> [--apply]
 *
 * Dry run unless --apply. --env must match the host in ROCK_API_URL, so
 * production writes need both --env prod and --apply. A JSON backup is written
 * (to .scratch/v3-template-migration/ unless --backup-dir) before any write,
 * and the result is read back from Rock and diffed. Exit 0 ok, 1 failed or
 * read-back mismatch, 2 refused.
 */
import { loadEnvConfig } from '@next/env';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { runRestoreCli, type CliDeps } from '../src/lib/v3/templates/cli';

export function nodeCliDeps(cwd: string = process.cwd()): CliDeps {
  return {
    env: process.env,
    fetch: (input, init) => fetch(input, init),
    now: () => new Date(),
    log: (line) => console.log(line),
    writeFile: async (path, content) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, { flag: 'wx' });
    },
    readFile: (path) => readFile(path, 'utf8'),
    defaultBackupDir: join(cwd, '.scratch', 'v3-template-migration'),
  };
}

export { runRestoreCli };

const invokedAsCli = /v3-restore-templates\.(?:ts|js)$/.test(process.argv[1] || '');
if (invokedAsCli) {
  loadEnvConfig(process.cwd());
  runRestoreCli(process.argv.slice(2), nodeCliDeps())
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
