import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createClient } from 'redis';
import { createOpenScopes, type AppPorts } from './kernel/app-mcp';
import { freePort, redisSuite } from './testRedis';

/** `scripts/mcp-switch.mjs`, run as it is run, against the Redis of this test. What it leaves is read by the shared code. */
const SCRIPT = path.join(process.cwd(), 'scripts/mcp-switch.mjs');
const PREFIX = 'connect:preview:made-up:';
const KEY = `${PREFIX}mcp:switch`;
const STEPS = { APP_MCP: 'on', APP_MCP_STEPS: '1,2' };

/** `typed` is what the person types, a line for each question, and `meanwhile` happens before they do. */
function run(args: string[], env: Record<string, string> = {}, typed: string[] = [], meanwhile?: () => Promise<unknown>) {
  const child = spawn(process.execPath, [SCRIPT, ...args], {
    env: {
      PATH: process.env.PATH ?? '',
      REDIS_URL: process.env.TEST_REDIS_URL ?? '',
      REDIS_KEY_PREFIX: PREFIX,
      VERCEL_ENV: 'preview',
      ...env,
    } as unknown as NodeJS.ProcessEnv,
  });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (out += chunk));
  // It may have ended without asking.
  child.stdin.on('error', () => undefined);
  const type = () => child.stdin.end(typed.map((line) => `${line}\n`).join(''));
  if (meanwhile) child.stdout.once('data', () => void meanwhile().then(type));
  else type();
  return new Promise<{ code: number | null; out: string }>((resolve) => child.on('close', (code) => resolve({ code, out })));
}

redisSuite('mcp-switch', () => {
  let client: ReturnType<typeof createClient>;
  beforeEach(async () => {
    client = createClient({ url: process.env.TEST_REDIS_URL });
    await client.connect();
    await client.flushDb();
  });
  afterEach(() => client.destroy());

  const stored = async () => JSON.parse((await client.get(KEY)) ?? 'null') as unknown;
  /** What a new pass may do, as the shared code reads the switch. */
  const scopes = async (env: Record<string, string> = STEPS) => {
    const ports = { redis: { get: (key: string) => client.get(key) }, redisPrefix: `${PREFIX}mcp:` } as unknown as AppPorts<unknown>;
    const open = await createOpenScopes(ports, env)();
    return open.ok ? open.scopes : null;
  };

  it('closes a step, a tool, then everything, and keeps what was closed before', async () => {
    expect(await scopes()).toEqual(['read', 'write']);
    const step = await run(['close', 'step', '2'], STEPS);
    expect([step.code, step.out]).toEqual([0, expect.stringContaining('Closed by the switch: step 2.')]);
    expect([await stored(), await scopes()]).toEqual([{ steps: [2] }, ['read']]);

    expect((await run(['close', 'tool', 'runsheet_songs'])).code).toBe(0);
    expect((await run(['close', 'step', '2'])).code).toBe(0);
    expect(await stored()).toEqual({ steps: [2], tools: ['runsheet_songs'] });

    expect((await run(['close', 'all'])).code).toBe(0);
    expect([await stored(), await scopes()]).toEqual([{ all: true, steps: [2], tools: ['runsheet_songs'] }, null]);
    // It stays closed until somebody takes it back.
    expect(await client.ttl(KEY)).toBe(-1);
  });

  it('shows what is closed and what the settings leave open, and changes nothing', async () => {
    expect((await run(['show'], STEPS)).out).toContain('Closed by the switch: nothing.');
    await client.set(KEY, JSON.stringify({ steps: [2], tools: ['runsheet_songs'] }));
    const { code, out } = await run(['show'], STEPS);
    expect(code).toBe(0);
    expect(out).toContain('Closed by the switch: step 2, tool runsheet_songs.');
    expect(out).toContain('open now: step 1.');
    expect(await stored()).toEqual({ steps: [2], tools: ['runsheet_songs'] });
  });

  it('takes the closing back only for the word reopen, and says first which steps the settings then leave open', async () => {
    await client.set(KEY, JSON.stringify({ all: true }));
    for (const typed of [[], [''], ['yes'], ['REOPEN']]) {
      const { code, out } = await run(['reopen'], STEPS, typed);
      expect([typed, code, out]).toEqual([typed, 2, expect.stringContaining('Nothing was changed.')]);
      expect(await stored()).toEqual({ all: true });
    }
    const { code, out } = await run(['reopen'], STEPS, ['reopen']);
    expect([code, out]).toEqual([0, expect.stringContaining('open after this: steps 1, 2.')]);
    expect([await stored(), await scopes()]).toEqual([null, ['read', 'write']]);
  });

  it('leaves a closing that somebody else made in the meantime', async () => {
    await client.set(KEY, JSON.stringify({ steps: [2] }));
    const { code, out } = await run(['reopen'], STEPS, ['reopen'], () => client.set(KEY, JSON.stringify({ all: true })));
    expect([code, out]).toEqual([1, expect.stringContaining('Nothing was changed.')]);
    expect(await stored()).toEqual({ all: true });
  });

  /** The prefix the app itself works out from the same settings. */
  function appPrefix(env: Record<string, string>): string {
    const before = process.env;
    process.env = { ...before, ...env };
    try {
      let prefix = '';
      jest.isolateModules(() => {
        prefix = (jest.requireActual('@/constants/server') as { REDIS_KEY_PREFIX: string }).REDIS_KEY_PREFIX;
      });
      return prefix;
    } finally {
      process.env = before;
    }
  }

  it.each([
    ['production', { VERCEL_ENV: 'production', REDIS_KEY_PREFIX: '' }],
    ['a preview', { VERCEL_ENV: 'preview', REDIS_KEY_PREFIX: '', VERCEL_GIT_COMMIT_REF: 'feat/Made_up' }],
    ['a deployment with its own prefix', { VERCEL_ENV: 'production', REDIS_KEY_PREFIX: 'made-up-own:' }],
  ])('writes where the app reads on %s', async (_what, env) => {
    expect((await run(['close', 'all'], env, ['production'])).code).toBe(0);
    expect(await client.keys('*')).toEqual([`${appPrefix(env)}mcp:switch`]);
  });

  it('cannot open a step the settings do not name', async () => {
    await client.set(KEY, JSON.stringify({ steps: [1, 2, 3] }));
    const only = { APP_MCP: 'on', APP_MCP_STEPS: '1' };
    expect((await run(['reopen'], only, ['reopen'])).out).toContain('open after this: step 1.');
    expect(await scopes(only)).toEqual(['read']);
    expect((await run(['show'], {})).out).toContain('open now: nothing.');
  });

  it.each([
    ['production', { VERCEL_ENV: 'production' }, PREFIX],
    ['a deployment it cannot tell', { VERCEL_ENV: '' }, PREFIX],
    ['the keys of production under another name', { VERCEL_ENV: 'preview', REDIS_KEY_PREFIX: 'runsheet:prod:' }, 'runsheet:prod:'],
    ['a prefix that does not say it is a preview', { VERCEL_ENV: 'preview', REDIS_KEY_PREFIX: 'made-up-prefix:' }, 'made-up-prefix:'],
    ['the keys production has with no prefix set', { VERCEL_ENV: 'production', REDIS_KEY_PREFIX: '' }, 'runsheet:prod:'],
  ])('asks for the word production before %s', async (_what, env, prefix) => {
    const key = `${prefix}mcp:switch`;
    for (const typed of [[], ['yes']]) {
      const { code, out } = await run(['close', 'all'], env, typed);
      expect([code, out]).toEqual([2, expect.stringContaining('Nothing was changed.')]);
      expect(await client.get(key)).toBeNull();
    }
    expect((await run(['close', 'all'], env, ['production'])).code).toBe(0);
    expect(await client.get(key)).toBe('{"all":true}');
    // Each word answers its own question.
    expect((await run(['reopen'], env, ['production'])).code).toBe(2);
    expect((await run(['reopen'], env, ['production', 'reopen'])).code).toBe(0);
    expect(await client.get(key)).toBeNull();
  });

  it('finds the keys of a preview branch as the app names them', async () => {
    const env = { REDIS_KEY_PREFIX: '', VERCEL_GIT_COMMIT_REF: 'Feat/Made_up' };
    expect((await run(['close', 'all'], env)).code).toBe(0);
    expect(await client.keys('*')).toEqual(['connect:preview:feat-made-up:mcp:switch']);
  });

  it.each(['not json', '{"all":"yes"}', '[]', '{"other":true}'])('opens nothing by writing over a switch that cannot be read (%s)', async (broken) => {
    await client.set(KEY, broken);
    // The shared code treats it as closed.
    expect(await scopes()).toBeNull();
    for (const args of [['close', 'step', '2'], ['close', 'tool', 'runsheet_songs'], ['show']]) {
      expect((await run(args, STEPS)).out).toContain('cannot be read');
      expect(await client.get(KEY)).toBe(broken);
    }
    expect((await run(['close', 'all'])).code).toBe(0);
    expect([await stored(), await scopes()]).toEqual([{ all: true }, null]);
  });

  it('closes a tool this copy of the code does not have, and says so', async () => {
    const { code, out } = await run(['close', 'tool', 'runsheet_made_up']);
    expect([code, out]).toEqual([0, expect.stringContaining('has no tool of that name')]);
    expect((await run(['close', 'tool', 'runsheet_songs'])).out).not.toContain('has no tool of that name');
    expect(await stored()).toEqual({ tools: ['runsheet_made_up', 'runsheet_songs'] });
  });

  it('never prints the address of Redis or the prefix', async () => {
    const all = await Promise.all([run(['show'], STEPS), run(['close', 'all']), run(['reopen'], STEPS, ['reopen']), run(['close'])]);
    for (const { out } of all) {
      expect(out).not.toContain(PREFIX);
      expect(out).not.toContain('127.0.0.1');
    }
  });
});

describe('mcp-switch without a Redis', () => {
  it('says only the kind of the error when Redis does not answer', async () => {
    const port = await freePort();
    const { code, out } = await run(['close', 'all'], { REDIS_URL: `redis://made-up-user:made-up-password@127.0.0.1:${port}` });
    expect([code, out]).toEqual([1, expect.stringContaining('Redis did not answer')]);
    expect(out).not.toMatch(/made-up|127\.0\.0\.1/);
    expect(out).not.toContain(String(port));
  });

  it.each([
    ['REDIS_URL', { REDIS_URL: '' }],
    ['REDIS_KEY_PREFIX', { REDIS_KEY_PREFIX: '', VERCEL_ENV: '' }],
    ['VERCEL_GIT_COMMIT_REF', { REDIS_KEY_PREFIX: '' }],
  ])('asks for %s when it is missing', async (name, env) => {
    const { code, out } = await run(['show'], { REDIS_URL: 'redis://127.0.0.1:1', ...env });
    expect([code, out]).toEqual([2, expect.stringContaining(name)]);
  });

  it.each([[], ['open'], ['close'], ['close', 'step'], ['close', 'step', '0'], ['close', 'step', 'two'], ['close', 'tool', 'made-up-secret'], ['show', 'more'], ['close', 'all', '2']])(
    'does nothing for %j %j %j, and does not repeat it',
    async (...args) => {
      const { code, out } = await run(args.filter((arg) => typeof arg === 'string'), { REDIS_URL: 'redis://127.0.0.1:1' });
      expect([code, out]).toEqual([2, expect.stringContaining('Usage:')]);
      expect(out).not.toContain('made-up-secret');
    },
  );
});
