/**
 * Shared command-line layer for scripts/v3-migrate-templates.ts and
 * scripts/v3-restore-templates.ts: argument parsing, the environment guard,
 * a fetch-based Rock client that physically refuses writes in a dry run, and
 * backup file handling. IO comes in through `CliDeps` so tests drive it with
 * a fake Rock and an in-memory file system. Relative imports only (ts-node).
 */
import type { RockParams, TemplateRock } from './rock';
import {
  BackupValidationError,
  ROCK_ENVS,
  ROCK_HOSTS,
  runMigration,
  runRestore,
  validateBackup,
  type RockEnv,
  type TemplateBackup,
} from './migration';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface CliDeps {
  env: Record<string, string | undefined>;
  fetch: FetchLike;
  now: () => Date;
  log: (line: string) => void;
  /** Creates parent directories; must fail rather than overwrite an existing file. */
  writeFile: (path: string, content: string) => Promise<void>;
  readFile: (path: string) => Promise<string>;
  /** Where backups go unless --backup-dir is given. */
  defaultBackupDir: string;
}

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_REFUSED = 2;

export interface CliArgs {
  env: RockEnv | null;
  apply: boolean;
  backupDir: string | null;
  backup: string | null;
  help: boolean;
}

export class CliRefusal extends Error {}

export function parseArgs(argv: string[], allowBackupArg: boolean): CliArgs {
  const args: CliArgs = { env: null, apply: false, backupDir: null, backup: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s, 2);
    const value = () => {
      const v = inline ?? argv[++i];
      if (v === undefined || v.startsWith('--')) throw new CliRefusal(`${flag} needs a value.`);
      return v;
    };
    switch (flag) {
      case '--env': {
        const env = value();
        if (!(ROCK_ENVS as string[]).includes(env)) throw new CliRefusal(`--env must be one of ${ROCK_ENVS.join(', ')}.`);
        args.env = env as RockEnv;
        break;
      }
      case '--apply':
        if (inline !== undefined) throw new CliRefusal('--apply takes no value.');
        args.apply = true;
        break;
      case '--backup-dir':
        args.backupDir = value();
        break;
      case '--backup':
        if (!allowBackupArg) throw new CliRefusal('Unknown argument --backup.');
        args.backup = value();
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        throw new CliRefusal(`Unknown argument ${argv[i]}.`);
    }
  }
  return args;
}

export interface Target {
  env: RockEnv;
  baseUrl: string;
  host: string;
  apiKey: string;
}

/**
 * The Rock instance comes from ROCK_API_URL (as for the app); --env must name
 * it. A production URL with --env preview, or the reverse, is refused, so a
 * stray .env.local can never point a "preview" run at production. Writes need
 * --apply in every environment; production writes therefore need both
 * --env prod and --apply. Without --apply the run is a read-only dry run.
 */
export function resolveTarget(args: CliArgs, env: CliDeps['env']): Target {
  if (!args.env) throw new CliRefusal('--env preview|prod is required.');
  const baseUrl = (env.ROCK_API_URL || env.NEXT_PUBLIC_ROCK_API_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (env.ROCK_API_KEY || '').trim();
  if (!baseUrl || !apiKey) throw new CliRefusal('ROCK_API_URL (or NEXT_PUBLIC_ROCK_API_URL) and ROCK_API_KEY are required.');
  let host: string;
  try {
    host = new URL(baseUrl).hostname.toLowerCase();
  } catch {
    throw new CliRefusal('ROCK_API_URL is not a valid URL.');
  }
  if (host !== ROCK_HOSTS[args.env]) {
    throw new CliRefusal(`ROCK_API_URL points at ${host}, but --env ${args.env} expects ${ROCK_HOSTS[args.env]}. Refusing.`);
  }
  return { env: args.env, baseUrl, host, apiKey };
}

export interface RockHttpClient extends TemplateRock {
  writeCount(): number;
}

export function createRockHttpClient(
  target: Target,
  fetchImpl: FetchLike,
  options: { allowWrites: boolean },
): RockHttpClient {
  let writes = 0;
  const request = async (method: string, path: string, params?: RockParams, body?: unknown) => {
    if (method !== 'GET') {
      if (!options.allowWrites) throw new Error(`Dry run: refusing ${method} ${path}.`);
      writes++;
    }
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined) query.append(key, String(value));
    }
    const qs = query.toString();
    const response = await fetchImpl(`${target.baseUrl}${path}${qs ? `?${qs}` : ''}`, {
      method,
      headers: {
        'Authorization-Token': target.apiKey,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Rock API error: ${response.status} ${text.slice(0, 300)}`);
    if (!text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };
  return {
    get: (path, params) => request('GET', path, params),
    post: (path, body, params) => request('POST', path, params, body),
    patch: (path, body) => request('PATCH', path, undefined, body),
    delete: (path) => request('DELETE', path),
    writeCount: () => writes,
  };
}

function backupWriter(deps: CliDeps, dir: string, written: string[]) {
  return async (backup: TemplateBackup) => {
    const stamp = backup.createdAt.replace(/[:.]/g, '-');
    const path = `${dir.replace(/\/+$/, '')}/${backup.purpose}-${backup.env}-${stamp}.json`;
    await deps.writeFile(path, `${JSON.stringify(backup, null, 2)}\n`);
    written.push(path);
    deps.log(`Backup (${backup.purpose}) written to ${path}`);
    return path;
  };
}

const MIGRATE_USAGE = `Usage: scripts/v3-migrate-templates.ts --env preview|prod [--apply] [--backup-dir DIR]
Marks each campus master template as the default Sunday template.
Dry run unless --apply. Production writes need --env prod and --apply.`;

const RESTORE_USAGE = `Usage: scripts/v3-restore-templates.ts --env preview|prod --backup FILE [--apply] [--backup-dir DIR]
Puts template attributes back to a migration backup. Dry run unless --apply.`;

async function runCli(
  argv: string[],
  deps: CliDeps,
  usage: string,
  isRestore: boolean,
): Promise<number> {
  let args: CliArgs;
  let target: Target;
  try {
    args = parseArgs(argv, isRestore);
    if (args.help) {
      deps.log(usage);
      return EXIT_OK;
    }
    target = resolveTarget(args, deps.env);
    if (isRestore && !args.backup) throw new CliRefusal('--backup FILE is required.');
  } catch (error) {
    if (error instanceof CliRefusal) {
      deps.log(`Refused: ${error.message}\n${usage}`);
      return EXIT_REFUSED;
    }
    throw error;
  }

  const rock = createRockHttpClient(target, deps.fetch, { allowWrites: args.apply });
  const backups: string[] = [];
  const options = {
    apply: args.apply,
    env: target.env,
    rockHost: target.host,
    now: deps.now,
    writeBackup: backupWriter(deps, args.backupDir || deps.defaultBackupDir, backups),
  };
  deps.log(
    args.apply
      ? `APPLY against ${target.host} (${target.env}).`
      : `DRY RUN against ${target.host} (${target.env}): no writes. Writes need --apply${target.env === 'prod' ? ' with --env prod' : ''}.`,
  );

  try {
    let report;
    if (isRestore) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await deps.readFile(args.backup as string));
      } catch (error) {
        throw new BackupValidationError([`cannot read ${args.backup}: ${error instanceof Error ? error.message : String(error)}`]);
      }
      report = await runRestore(rock, validateBackup(parsed, { env: target.env, rockHost: target.host }), options);
    } else {
      report = await runMigration(rock, options);
    }
    deps.log(JSON.stringify({ ...report, rockWrites: rock.writeCount() }, null, 2));
    if (report.readBack && !report.readBack.ok) {
      deps.log('Read-back found differences (see readBack.diffs).');
      return EXIT_FAILED;
    }
    return EXIT_OK;
  } catch (error) {
    if (error instanceof BackupValidationError) {
      deps.log(`Refused: ${error.message}`);
      return EXIT_REFUSED;
    }
    deps.log(`Failed after ${rock.writeCount()} Rock write(s): ${error instanceof Error ? error.message : String(error)}`);
    if (backups.length && rock.writeCount() > 0) {
      deps.log(
        `Rollback: restore from ${backups[0]}. If you re-run first, keep using this backup: ` +
          'a later backup records the partly changed state.',
      );
    }
    return EXIT_FAILED;
  }
}

export function runMigrateCli(argv: string[], deps: CliDeps): Promise<number> {
  return runCli(argv, deps, MIGRATE_USAGE, false);
}

export function runRestoreCli(argv: string[], deps: CliDeps): Promise<number> {
  return runCli(argv, deps, RESTORE_USAGE, true);
}
