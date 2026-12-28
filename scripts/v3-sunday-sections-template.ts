/**
 * Creates the template "Sunday with sections" (runsheet 255) for one campus from that campus's current
 * default Sunday template: the same rows, notes and order, with Fast Songs (ends 75 minutes after the
 * start) and Slow Songs (10 min for each of its songs) as sections. The current template is left as it is and stays the default.
 *
 * Run from the repo root (reads ROCK_API_URL / ROCK_API_KEY from .env.local):
 *   TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
 *     scripts/v3-sunday-sections-template.ts --env preview --campus MNL [--apply] [--accept-times]
 *     scripts/v3-sunday-sections-template.ts --env preview --remove FILE [--apply]
 *
 * Dry run unless --apply. --env must match the host in ROCK_API_URL. The SECTION field must exist first
 * (scripts/v3-section-field.ts). When the source template's times do not fit, the dry run says which rows
 * move and --apply also needs --accept-times. The source template is saved (to
 * .scratch/v3-sunday-sections/ unless --backup-dir) before any write, the result is read back, and
 * --remove takes the "created" file saved there. Exit 0 ok, 1 failed or read-back mismatch, 2 refused.
 */
import { loadEnvConfig } from '@next/env';
import { join } from 'path';
import { runSundaySectionsCli } from '../src/lib/v3/sections/template/cli';
import { nodeCliDeps } from './v3-migrate-templates';

const invokedAsCli = /v3-sunday-sections-template\.(?:ts|js)$/.test(process.argv[1] || '');
if (invokedAsCli) {
  loadEnvConfig(process.cwd());
  runSundaySectionsCli(process.argv.slice(2), { ...nodeCliDeps(), defaultBackupDir: join(process.cwd(), '.scratch', 'v3-sunday-sections') })
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
