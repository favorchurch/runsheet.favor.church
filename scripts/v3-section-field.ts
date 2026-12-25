/**
 * Creates the Rock field section headings are stored in (runsheet 255): key SECTION, name Section,
 * Text, on content channel items of type 13, Guid c57e8f40-9f6e-4f60-a658-6afce1b3d472.
 *
 * Run from the repo root (reads ROCK_API_URL / ROCK_API_KEY from .env.local):
 *   TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
 *     scripts/v3-section-field.ts --env preview [--apply] [--remove]
 *
 * Dry run unless --apply. --env must match the host in ROCK_API_URL. The type's field list is saved
 * (to .scratch/v3-section-field/ unless --backup-dir) before any write, and the result is read back.
 * --remove deletes the field. It refuses when a setting differs from the field it creates, and while
 * the field holds any value: on an activity, on a deleted one, or naming none. Nobody may edit runsheets
 * while --remove --apply runs: the values are counted again right before the delete, but a small gap
 * remains, and a value saved in it is lost.
 * Exit 0 ok, 1 failed or read-back mismatch, 2 refused.
 */
import { loadEnvConfig } from '@next/env';
import { join } from 'path';
import { runSectionFieldCli } from '../src/lib/v3/sections/field/cli';
import { nodeCliDeps } from './v3-migrate-templates';

const invokedAsCli = /v3-section-field\.(?:ts|js)$/.test(process.argv[1] || '');
if (invokedAsCli) {
  loadEnvConfig(process.cwd());
  runSectionFieldCli(process.argv.slice(2), { ...nodeCliDeps(), defaultBackupDir: join(process.cwd(), '.scratch', 'v3-section-field') })
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
