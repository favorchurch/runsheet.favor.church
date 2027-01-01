import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { TOOLS } from './appMcp';
import { GUIDES } from './guides';
import type { McpTool } from './kernel/app-mcp';
import { callTool, openPage, passFor, pressPage, rpc, type ProofApp } from './kernel/app-mcp-proof';
import expectedByRole from './roles.expected.json';
import { askingApp, FIRST, madeUpChanges, ORIGIN, userOf as mockUserOf } from './testAsking';
import { PEOPLE, ROLES, type Role } from './testPeople';
import { redisSuite } from './testRedis';
import { roleRock } from './testRock';

/**
 * A step stays shut until `APP_MCP_STEPS` names it, whatever is merged. The lists here are written by hand: a tool that
 * comes with the wrong step or class fails here before it can open to anybody.
 */
const mockSignedIn = new AsyncLocalStorage<string | null>();

jest.mock('redis', () => jest.requireActual<typeof import('./testRedis')>('./testRedis').keepingClients(jest.requireActual<typeof import('redis')>('redis')));
jest.mock('next/headers', () => ({ headers: async () => new Headers() }));
jest.mock('@auth0/nextjs-auth0', () => ({
  getSession: async () => {
    const user = mockUserOf(mockSignedIn.getStore());
    return user ? { user } : null;
  },
}));
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  ROCK_API_URL: 'https://rock.example.test/api',
  ROCK_API_KEY: 'app-key',
  get REDIS_URL() {
    return process.env.TEST_REDIS_URL ?? '';
  },
}));

const STEP_1 = [
  'runsheet_changes',
  'runsheet_compare',
  'runsheet_me',
  'runsheet_my_roster',
  'runsheet_order',
  'runsheet_people_search',
  'runsheet_planning_options',
  'runsheet_service_details',
  'runsheet_services',
  'runsheet_songs',
  'runsheet_team_roster',
];
/** All that step 2 may ever hold. */
const STEP_2 = ['runsheet_edit_activity', 'runsheet_add_activity', 'runsheet_move_activity', 'runsheet_edit_many', 'runsheet_copy_rows', 'runsheet_suggest_event'];
/** The tools of the app after step 1, each with its step and good arguments. Each new tool adds itself here. */
const LATER: Record<string, { step: number; args: Record<string, unknown> }> = {};

const names = (tools: readonly { name: string }[]) => tools.map(({ name }) => name).sort();
const madeUpArgs = { id: FIRST };

describe('the steps of the tools', () => {
  it('has exactly the eleven tools of today in step 1, and all of them only read', () => {
    const first = TOOLS.filter(({ step }) => step === 1);
    expect(names(first)).toEqual(STEP_1);
    expect(first.filter((tool) => tool.class !== 'read')).toEqual([]);
  });

  it('has every later tool written down here, with its step', () => {
    const later = TOOLS.filter(({ step }) => step !== 1).map(({ name, step }) => [name, step]);
    expect(Object.fromEntries(later)).toEqual(Object.fromEntries(Object.entries(LATER).map(([name, { step }]) => [name, step])));
  });

  it('has nothing in step 2 but the six everyday edits, and none of them deletes or emails', () => {
    const second = TOOLS.filter(({ step }) => step === 2);
    expect(second.filter(({ name }) => !STEP_2.includes(name))).toEqual([]);
    expect(second.filter((tool) => tool.class === 'delete' || tool.class === 'email')).toEqual([]);
    // And the other way round: none of the six comes in another step.
    expect(TOOLS.filter(({ name, step }) => STEP_2.includes(name) && step !== 2)).toEqual([]);
  });
});

/** Every place a setting gets a value, in an assignment, an object, a shell line or a YAML file. Comparing is no setting. */
const SETS = /\bAPP_MCP(?:_STEPS|_TESTERS)?\b['"`\]]*\s*(?:(?:\?\?|\|\||&&|\+)?=(?!=)|:)/;

describe('the settings', () => {
  const ROOT = process.cwd();
  // The proof half of the shared code gives its own made-up app settings. Only tests load it, which `ports.test.ts` checks.
  const isTest = (file: string) => /\.test\.tsx?$/.test(file) || file === path.join('src', 'mcp', 'kernel', 'app-mcp-proof.js');
  const under = (dir: string) => readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => path.relative(ROOT, path.join(one.parentPath, one.name)));
  const config = readdirSync(ROOT, { withFileTypes: true }).filter((one) => one.isFile() && /\.(?:[cm]?[jt]s|json|ya?ml|toml)$/.test(one.name)).map(({ name }) => name);
  // Files of secrets are never read.
  const files = [...under('src'), ...under('scripts'), ...under('.github'), ...config].filter((file) => !path.basename(file).startsWith('.env') && !isTest(file));

  it('get no value from any source, script or config file', () => {
    expect(files).toEqual(expect.arrayContaining(['next.config.js', 'package.json', path.join('src', 'mcp', 'enabled.ts'), path.join('scripts', 'mcp-switch.mjs')]));
    expect(files.filter((file) => SETS.test(readFileSync(path.join(ROOT, file), 'utf8')))).toEqual([]);
  });

  // The search has to be able to find something, or the test above says nothing.
  it.each(["process.env.APP_MCP = 'on'", "process.env['APP_MCP_STEPS'] = '1,2'", "env.APP_MCP_STEPS ??= '2'", "env: { APP_MCP: 'on' }", '"APP_MCP_TESTERS": "1"', 'APP_MCP_STEPS=1,2 next start', 'APP_MCP: on'])(
    'are searched for %s',
    (line) => expect(SETS.test(line)).toBe(true),
  );

  it.each(["process.env.APP_MCP === 'on'", "env['APP_MCP_STEPS']", 'APP_MCP_REQUIRE_REDIS=1'])('may be read, as in %s', (line) => expect(SETS.test(line)).toBe(false));
});

type Sent = { method: string; path: string };
/** What no tool of step 2 may reach: a delete, a write to who serves, or anything that makes Rock send something. */
const beyondStep2 = (sent: Sent[]) =>
  sent.filter(({ method, path: at }) => method !== 'GET' && (method === 'DELETE' || /\/Attendances\b|Communication|Send|Email|Sms/i.test(at)));

const realFetch = globalThis.fetch;
const SETTINGS = ['APP_MCP', 'APP_MCP_STEPS', 'AUTH0_BASE_URL'] as const;

beforeAll(() => {
  process.env.AUTH0_BASE_URL = ORIGIN;
  process.env.APP_MCP = 'on';
});
afterAll(() => {
  for (const name of SETTINGS) delete process.env[name];
});

redisSuite('a shut step', () => {
  let rock: ReturnType<typeof roleRock>;
  let kit: ReturnType<typeof madeUpChanges>;
  /** Every request that left the app: to Rock, to the history, or to send a message. */
  let sent: Sent[];

  beforeEach(() => {
    process.env.APP_MCP_STEPS = '1';
    rock = roleRock();
    kit = madeUpChanges();
    sent = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      sent.push({ method: init?.method ?? 'GET', path: new URL(String(input)).pathname });
      return rock.fetchFake(input);
    }) as typeof fetch;
    for (const method of ['log', 'info', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.restoreAllMocks();
  });

  const MADE_UP_GUIDE = {
    path: 'mcp-guides/made-up-changes/SKILL.md',
    text: '---\nname: made-up-changes\ndescription: Made up for this test.\ntools: [runsheet_test_ask]\n---\n\nAsk with runsheet_test_ask.',
  };
  const makeApp = (tools: McpTool<CallerSession>[] = [...TOOLS, ...kit.tools], ports = kit.ports()) =>
    askingApp(
      {
        signedIn: (person, work) => mockSignedIn.run(person, work),
        takeRoleAway: (role) => rock.takeRoleAway(PEOPLE[role as Role].id),
      },
      { ports, tools, guides: tools.length > TOOLS.length ? [...GUIDES, MADE_UP_GUIDE] : GUIDES },
    );
  const listed = async (app: ProofApp, pass: string) => names((await rpc(app, pass, 'tools/list')).body.result!.tools as { name: string }[]);
  /** Every tool of a later step, the app's own and the made-up ones, with good arguments. */
  const later = () => [
    ...Object.entries(LATER).map(([name, { step, args }]) => ({ name, step, args })),
    ...kit.tools.map(({ name, step }) => ({ name, step, args: madeUpArgs })),
  ];
  const UNKNOWN = { code: -32602, message: 'Unknown tool' };
  /** Each of these is answered as a name that does not exist, and nothing leaves the app. */
  const expectShut = async (app: ProofApp, pass: string, tools: { name: string; args: Record<string, unknown> }[]) => {
    // Who the person is has been read by now.
    await listed(app, pass);
    sent.length = 0;
    for (const { name, args } of [...tools, { name: 'runsheet_not_there', args: {} }]) {
      expect([name, (await callTool(app, pass, name, args)).body.error]).toEqual([name, UNKNOWN]);
    }
    expect([sent, kit.writes]).toEqual([[], []]);
  };

  const WITH_A_PASS = ROLES.filter((role) => (expectedByRole as Record<string, unknown>)[role] !== null);
  it.each(WITH_A_PASS)('with step 1 open, %s has the list of today and nothing else answers', async (role) => {
    const app = makeApp();
    const pass = (await passFor(app, role))!;
    const today = [...STEP_1.filter((name) => name !== 'runsheet_planning_options' || !role.startsWith('rostered-')), 'runsheet_guide'].sort();
    expect(await listed(app, pass)).toEqual(today);
    await expectShut(app, pass, later());
  });

  it('gives a new pass the right to read alone while step 1 is the only one open', async () => {
    const app = makeApp();
    const scopes = async (pass: string) => {
      const who = await app.signIn.authenticate(new Request(`${ORIGIN}/mcp`, { headers: { authorization: `Bearer ${pass}` } }));
      return who.ok && who.grant.scopes;
    };
    const old = (await passFor(app, 'campus-editor'))!;
    expect(await scopes(old)).toEqual(['read']);
    process.env.APP_MCP_STEPS = '1,2';
    expect(await scopes((await passFor(app, 'campus-editor'))!)).toEqual(['read', 'write']);
    // The older pass stays what it was: its person has to allow again.
    for (const name of ['runsheet_test_edit', 'runsheet_test_ask']) {
      const answer = await callTool(app, old, name, madeUpArgs);
      expect([name, answer.status, answer.body.error]).toEqual([name, 403, 'insufficient_scope']);
    }
    expect(kit.writes).toEqual([]);
  });

  it.each([
    ['1', []],
    ['1,2', ['runsheet_test_ask', 'runsheet_test_edit']],
    ['1,2,3', ['runsheet_test_ask', 'runsheet_test_edit', 'runsheet_test_setting']],
    // The same lists can show all of them, or the lines above say nothing.
    ['1,2,3,4', ['runsheet_test_ask', 'runsheet_test_delete', 'runsheet_test_edit', 'runsheet_test_email', 'runsheet_test_setting']],
  ])('with steps %s, opens those and keeps the later ones shut', async (steps, open) => {
    process.env.APP_MCP_STEPS = steps;
    const app = makeApp();
    const pass = (await passFor(app, 'campus-editor'))!;
    expect((await listed(app, pass)).filter((name) => name.startsWith('runsheet_test_'))).toEqual(open);
    await expectShut(app, pass, later().filter(({ step }) => !steps.includes(String(step))));
  });

  it('refuses a change that was asked while step 2 was open and confirmed after it was shut', async () => {
    process.env.APP_MCP_STEPS = '1,2';
    const app = makeApp();
    const pass = (await passFor(app, 'campus-editor'))!;
    const ask = async () => String(((await callTool(app, pass, 'runsheet_test_ask', madeUpArgs)).body.result!.structuredContent as { changeId: string }).changeId);
    const [opened, unopened] = [await ask(), await ask()];
    const page = await openPage(app, 'campus-editor', opened);
    process.env.APP_MCP_STEPS = '1';
    for (const answer of [await pressPage(app, 'campus-editor', opened, page), await openPage(app, 'campus-editor', unopened)]) {
      expect([answer.status, answer.form, answer.html]).toEqual([403, null, expect.stringContaining('This can no longer be done.')]);
    }
    // Opening the step again does not bring them back.
    process.env.APP_MCP_STEPS = '1,2';
    expect((await pressPage(app, 'campus-editor', opened, page)).status).toBe(403);
    expect(kit.writes).toEqual([]);
  });

  it('refuses a tool and a waiting change once the quick switch has closed the tool', async () => {
    process.env.APP_MCP_STEPS = '1,2';
    const ports = kit.ports();
    const app = makeApp(undefined, ports);
    const pass = (await passFor(app, 'campus-editor'))!;
    const { changeId } = (await callTool(app, pass, 'runsheet_test_ask', madeUpArgs)).body.result!.structuredContent as { changeId: string };
    const page = await openPage(app, 'campus-editor', changeId);
    const script = spawnSync(process.execPath, [path.join(process.cwd(), 'scripts/mcp-switch.mjs'), 'close', 'tool', 'runsheet_test_ask'], {
      // The keys of this test are not surely those of a preview, so the script asks first.
      input: 'production\n',
      env: {
        PATH: process.env.PATH ?? '',
        REDIS_URL: process.env.TEST_REDIS_URL,
        REDIS_KEY_PREFIX: ports.redisPrefix.slice(0, -'mcp:'.length),
        VERCEL_ENV: 'preview',
      } as unknown as NodeJS.ProcessEnv,
    });
    expect(script.status).toBe(0);
    expect(await listed(app, pass)).not.toContain('runsheet_test_ask');
    await expectShut(app, pass, [{ name: 'runsheet_test_ask', args: madeUpArgs }]);
    expect((await pressPage(app, 'campus-editor', changeId, page)).status).toBe(403);
    expect(kit.writes).toEqual([]);
  });

  it('lists no guide of a later step while only step 1 is open', async () => {
    const guides = async () => {
      const app = makeApp();
      const pass = (await passFor(app, 'campus-editor'))!;
      const resources = (await rpc(app, pass, 'resources/list')).body.result!.resources as { uri: string }[];
      const skills = (await rpc(app, pass, 'skills/list')).body.result!.skills as unknown[];
      const told = (await callTool(app, pass, 'runsheet_guide', {})).body.result;
      return [resources, skills, told].map((one) => JSON.stringify(one));
    };
    for (const list of await guides()) {
      expect(list).toContain('runsheet-basics');
      expect(list).not.toContain('made-up-changes');
    }
    process.env.APP_MCP_STEPS = '1,2';
    for (const list of await guides()) expect(list).toContain('made-up-changes');
  });

  describe('what step 2 may reach', () => {
    /** Uses the tool as this person, with a yes when it asks for one, and gives what left the app. */
    const use = async (app: ProofApp, name: string, args: Record<string, unknown>) => {
      const pass = (await passFor(app, 'campus-editor'))!;
      const { body } = await callTool(app, pass, name, args);
      const { changeId } = (body.result?.structuredContent ?? {}) as { changeId?: string };
      if (changeId) await pressPage(app, 'campus-editor', changeId, await openPage(app, 'campus-editor', changeId));
      return sent;
    };
    beforeEach(() => {
      process.env.APP_MCP_STEPS = '1,2';
    });

    // No tool is there yet. Each that comes has to write something here, and nothing of the kinds above.
    it('is no delete, no write to who serves and no message, for every tool of step 2', async () => {
      for (const [name, { args }] of Object.entries(LATER).filter(([, { step }]) => step === 2)) {
        sent.length = 0;
        const reached = await use(makeApp(TOOLS), name, args);
        expect([name, reached.some(({ method }) => method !== 'GET')]).toEqual([name, true]);
        expect([name, beyondStep2(reached)]).toEqual([name, []]);
      }
    });

    // The check has to be able to find something, or the test above says nothing.
    it.each([
      ['DELETE', '/api/ContentChannelItems/11'],
      ['PUT', '/api/Attendances/ScheduledPersonConfirm'],
      ['POST', '/api/Attendances'],
      ['PUT', '/api/Attendances/ScheduledPersonSendConfirmationCommunication'],
      ['POST', '/api/Communications/Send/1'],
    ])('is checked for %s %s, at once or after a yes', async (method, at) => {
      const reach = async () => void (await fetch(`https://rock.example.test${at}`, { method }));
      const [edit, ask] = kit.tools;
      const made = [
        { ...edit, run: async () => reach().then(() => ({ text: '', data: {}, screen: {} })) },
        { ...ask, apply: reach },
      ] as McpTool<CallerSession>[];
      for (const { name } of made) {
        sent.length = 0;
        expect(beyondStep2(await use(makeApp([...TOOLS, ...made]), name, madeUpArgs))).toEqual([{ method, path: at }]);
      }
    });

    it('may be a change of an activity or a new one', () => {
      expect(beyondStep2([{ method: 'PATCH', path: '/api/ContentChannelItems/11' }, { method: 'POST', path: '/api/ContentChannelItems' }, { method: 'GET', path: '/api/Attendances' }])).toEqual([]);
    });
  });
});
