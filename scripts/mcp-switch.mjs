#!/usr/bin/env node
/**
 * The quick switch of the app's own assistants: it closes everything, a step or a tool for every connection, from the
 * next call on and without a deploy. It can only close. Taking the closing back leaves open what the settings
 * `APP_MCP` and `APP_MCP_STEPS` of the deployment open, and never more.
 *
 *   node scripts/mcp-switch.mjs show
 *   node scripts/mcp-switch.mjs close all
 *   node scripts/mcp-switch.mjs close step 2
 *   node scripts/mcp-switch.mjs close tool runsheet_songs
 *   node scripts/mcp-switch.mjs reopen
 *
 * It needs the environment of the deployment it is for: `REDIS_URL`, and `REDIS_KEY_PREFIX` or, where that is not set,
 * `VERCEL_ENV` and for a preview `VERCEL_GIT_COMMIT_REF`. No value of them is printed. It asks for the word production
 * before it connects to anything that is not surely a preview, and for the word reopen before it takes a closing back.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';

const TIMEOUT_MS = 10_000;
const PRODUCTION_PREFIX = 'runsheet:prod:';
const PREVIEW_PREFIX = 'connect:preview:';
const USAGE = `Usage: node scripts/mcp-switch.mjs show
       node scripts/mcp-switch.mjs close all
       node scripts/mcp-switch.mjs close step <number>
       node scripts/mcp-switch.mjs close tool <runsheet_name>
       node scripts/mcp-switch.mjs reopen`;
const NOTHING_CHANGED = 'Nothing was changed.';

/** Ends with a message of this script's own. Nothing that arrived from outside is ever part of it. */
function stop(message, code = 2) {
  console.error(message);
  process.exit(code);
}

function commandOf([name, what, which, ...more]) {
  if (more.length === 0) {
    if ((name === 'show' || name === 'reopen') && what === undefined) return { name };
    if (name === 'close' && what === 'all' && which === undefined) return { name, all: true };
    if (name === 'close' && what === 'step' && /^[1-9]\d?$/.test(which ?? '')) return { name, step: Number(which) };
    if (name === 'close' && what === 'tool' && /^runsheet_[a-z0-9_]{1,60}$/.test(which ?? '')) return { name, tool: which };
  }
  // What did not fit is not repeated: it may be something that should not be on a screen.
  return stop(USAGE);
}

/** What the app puts before its keys, worked out as `src/constants/server.ts` does. A missing part is never guessed. */
function prefixOf(env) {
  if (env.REDIS_KEY_PREFIX) return env.REDIS_KEY_PREFIX;
  if (env.VERCEL_ENV === 'production') return PRODUCTION_PREFIX;
  if (env.VERCEL_ENV !== 'preview') return stop('Set REDIS_KEY_PREFIX as the deployment has it, or VERCEL_ENV.');
  const branch = env.VERCEL_GIT_COMMIT_REF?.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  return branch ? `${PREVIEW_PREFIX}${branch}:` : stop('Set VERCEL_GIT_COMMIT_REF to the branch of the preview, or REDIS_KEY_PREFIX.');
}

let lines;
/** Goes on only for this very word. */
async function askFor(word, why) {
  process.stdout.write(`${why}\nType ${word} to go on: `);
  lines ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  const { value } = await lines.next();
  process.stdout.write('\n');
  if (value?.trim() !== word) stop(NOTHING_CHANGED);
}

const isList = (value, fits) => value === undefined || (Array.isArray(value) && value.every(fits));
/** What is closed, or null when it cannot be read. The app then answers nobody, so it counts as closed. */
function closedIn(stored) {
  if (stored === null) return {};
  let closed;
  try {
    closed = JSON.parse(stored);
  } catch {
    return null;
  }
  if (typeof closed !== 'object' || closed === null || Array.isArray(closed)) return null;
  const { all, steps, tools, ...other } = closed;
  const fits = Object.keys(other).length === 0 && (all === undefined || typeof all === 'boolean') && isList(steps, Number.isInteger);
  return fits && isList(tools, (tool) => typeof tool === 'string') ? closed : null;
}

const several = (word, list) => `${word}${list.length > 1 ? 's' : ''} ${list.join(', ')}`;
function saysClosed(closed) {
  if (closed === null) return 'The switch holds something that cannot be read, so the app answers no assistant.';
  const parts = [
    ...(closed.all ? ['everything'] : []),
    ...(closed.steps?.length ? [several('step', closed.steps)] : []),
    ...(closed.tools?.length ? [several('tool', closed.tools)] : []),
  ];
  return `Closed by the switch: ${parts.join(', ') || 'nothing'}.`;
}

/** The steps the settings open and this leaves open. Only as good as the settings this script was given. */
function saysOpen(when, closed) {
  const mode = process.env.APP_MCP;
  const shut = closed === null || closed.all || (mode !== 'on' && mode !== 'testers');
  const named = (process.env.APP_MCP_STEPS ?? '').split(',').map((step) => step.trim());
  const steps = shut ? [] : named.filter((step) => /^[1-9]\d*$/.test(step) && !closed.steps?.includes(Number(step)));
  const who = steps.length && mode === 'testers' ? ', for the testers only' : '';
  return `By the settings given here, open ${when}: ${steps.length ? several('step', steps) : 'nothing'}${who}.`;
}

/** Whether the sources next to this script name the tool. */
function isKnownTool(tool) {
  if (tool === 'runsheet_guide' || tool === 'runsheet_change_status') return true;
  const tools = fileURLToPath(new URL('../src/mcp/', import.meta.url));
  return readdirSync(tools, { recursive: true })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('test') && !file.startsWith('kernel'))
    .some((file) => readFileSync(`${tools}${file}`, 'utf8').includes(`'${tool}'`));
}

const withOne = (list = [], one) => [...new Set([...list, one])].sort((a, b) => (a < b ? -1 : 1));
function closing(closed, command) {
  if (command.all) return { ...closed, all: true };
  return command.step ? { ...closed, steps: withOne(closed.steps, command.step) } : { ...closed, tools: withOne(closed.tools, command.tool) };
}

/** Writes only over what was read, so that two people closing at once cannot undo each other. */
const WRITE = `
if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] then return 0 end
if ARGV[2] == '' then redis.call('DEL', KEYS[1]) else redis.call('SET', KEYS[1], ARGV[2]) end
return 1`;

const command = commandOf(process.argv.slice(2));
const url = process.env.REDIS_URL;
if (!url) stop('Set REDIS_URL as the deployment has it.');
const prefix = prefixOf(process.env);
const key = `${prefix}mcp:switch`;
if (process.env.VERCEL_ENV !== 'preview' || !prefix.startsWith(PREVIEW_PREFIX)) {
  await askFor('production', 'This is production, or cannot be told from it.');
}

let client;
/** One command. An error is named by its kind only: its message could hold the address. */
async function redis(ask, onError) {
  let timer;
  const late = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('late')), TIMEOUT_MS);
  });
  try {
    return await Promise.race([ask(), late]);
  } catch (error) {
    return stop(`Redis did not answer (${error?.code ?? error?.name ?? 'Error'}). ${onError}`, 1);
  } finally {
    clearTimeout(timer);
  }
}

const stored = await redis(async () => {
  client = createClient({ url, socket: { connectTimeout: TIMEOUT_MS, reconnectStrategy: false } });
  client.on('error', () => undefined);
  await client.connect();
  return client.get(key);
}, NOTHING_CHANGED);

const closed = closedIn(stored);
console.log(saysClosed(closed));
let next;
if (command.name === 'show') {
  console.log(saysOpen('now', closed));
} else if (command.name === 'reopen') {
  if (stored === null) stop(NOTHING_CHANGED, 0);
  await askFor('reopen', saysOpen('after this', {}));
  next = '';
} else {
  // Writing one step or tool over it would open all the others.
  if (closed === null && !command.all) stop(`${NOTHING_CHANGED} Use close all, or reopen to begin again.`, 1);
  if (command.tool && !isKnownTool(command.tool)) console.log('This copy of the code has no tool of that name. It is closed by that name all the same: check how it is written.');
  next = JSON.stringify(closing(closed ?? {}, command));
}

if (next !== undefined) {
  const wrote = await redis(() => client.eval(WRITE, { keys: [key], arguments: [stored ?? '', next] }), 'It may have been changed: look with show.');
  if (wrote !== 1) stop(`Somebody else used the switch just now. ${NOTHING_CHANGED} Look with show, and try again.`, 1);
  console.log(`Done, from the next call on. ${saysClosed(closedIn(next || null))}`);
}
process.exit(0);
