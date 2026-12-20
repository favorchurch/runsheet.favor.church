// Full test gate. The suites in jest.slow-suites.json time out when they share a busy
// machine with the rest of the run, so they run after it in their own jest run with one worker.
// Any argument (a path, a flag) skips the split and runs plain jest with those arguments.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const jest = (jestArgs, env = {}) =>
  spawnSync('jest', jestArgs, { stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 1;

if (args.length > 0) process.exit(jest(args));

const slow = JSON.parse(readFileSync(new URL('../jest.slow-suites.json', import.meta.url), 'utf8'));
const rest = jest([], { JEST_SKIP_SLOW_SUITES: '1' });
const slowRun = jest(['--maxWorkers=1', ...slow]);
process.exit(rest || slowRun);
