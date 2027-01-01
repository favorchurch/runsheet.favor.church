import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AsyncLocalStorage } from 'node:async_hooks';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_ID_CLAIM, ROCK_PERSON_IDS_CLAIM } from '@/auth0-hooks/server/claims';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { requireV3ChannelEditAccess, requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { appMcp } from './appMcp';
import * as kernel from './kernel/app-mcp';
import { callTool, passFor, proveExample, rpc, SPECIAL_PEOPLE, type ProofApp } from './kernel/app-mcp-proof';
import { runsheetPorts } from './ports';
import expectedByRole from './roles.expected.json';
import { emailOf, PEOPLE, ROLES, type MadeUpPerson, type Role } from './testPeople';
import { redisSuite } from './testRedis';
import { ROLE_RUNSHEETS, roleRock } from './testRock';

/**
 * Who gets a pass, role by role: each made-up person is asked about through the website's own session and through an
 * assistant's pass, and both answers are compared with `roles.expected.json`, written by hand from the access rules.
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

const ORIGIN = 'https://runsheet.example.test';

function mockUserOf(role: string | null | undefined): Record<string, unknown> | null {
  if (!role) return null;
  const person: MadeUpPerson = PEOPLE[role as Role];
  return {
    sub: `auth0|made-up-${role}`,
    email: emailOf(role as Role),
    email_verified: true,
    [ROCK_PERSON_ID_CLAIM]: person.id,
    [ROCK_PERSON_FOUND_CLAIM]: true,
    [ROCK_PERSON_IDS_CLAIM]: [person.id, ...(person.secondId ? [person.secondId] : [])],
  };
}

type Access = { campuses: string[]; editCampuses: string[]; roles: string[]; view: string[]; edit: string[] } | null;
const expected: Record<string, Access> = expectedByRole;

/** What the website's own rules give whoever this runs as: the signed-in person, or the person behind a pass. */
async function accessNow(): Promise<Access> {
  const session = await getRockSession();
  if (!assertRunsheetViewAccess(session).allowed) return null;
  const sheets = Object.entries(ROLE_RUNSHEETS);
  const allowed = async (gate: typeof requireV3ChannelViewAccess) => {
    const answers = await Promise.all(sheets.map(([, { Id }]) => gate(Id)));
    return sheets.filter((_sheet, at) => answers[at].allowed).map(([name]) => name);
  };
  return {
    campuses: [...(session.access.runsheetCampuses ?? [])].sort(),
    editCampuses: [...(session.access.runsheetEditCampuses ?? [])].sort(),
    roles: Object.keys(session.rolesMap).sort(),
    view: await allowed(requireV3ChannelViewAccess),
    edit: await allowed(requireV3ChannelEditAccess),
  };
}

const NO_INPUT = { type: 'object', properties: {} };
const probe = (name: string) => ({
  name,
  title: 'Probe',
  description: 'A tool of this test only.',
  inputSchema: NO_INPUT,
  visibleTo: () => true,
  parse: () => ({}),
});

/** Tools only this test has: one says what the pass gives, and one is not a read, so its access is resolved afresh. */
const PROBES: kernel.McpTool<Awaited<ReturnType<typeof getRockSession>>>[] = [
  {
    ...probe('runsheet_probe_access'),
    step: 1,
    class: 'read',
    run: async () => ({ text: 'access', data: { access: await accessNow() }, screen: {} }),
  },
  { ...probe('runsheet_probe_fresh'), step: 2, class: 'edit', run: async () => ({ text: 'ran', data: {}, screen: {} }) },
];

/** The app's own sign-in, in front of a `/mcp` that has the probes, over the app's own ports. */
function probeApp(rock: ReturnType<typeof roleRock>, ports = runsheetPorts()): ProofApp {
  const probed = kernel.createAppMcp({ ports, tools: PROBES, instructions: 'A probe for this test.', version: '0.0.0', log: () => {} });
  return {
    origin: ORIGIN,
    mcp: probed.mcp,
    confirm: probed.confirm,
    signIn: appMcp().signIn,
    signedIn: (person, work) => mockSignedIn.run(person, work),
    takeRoleAway: (role) => rock.takeRoleAway(PEOPLE[role as Role].id),
  };
}

/** The access a pass gives now, or `null` when `/mcp` says it has ended. */
async function throughPass(app: ProofApp, pass: string): Promise<Access> {
  const { status, body } = await callTool(app, pass, 'runsheet_probe_access', {});
  if (status === 403 && (body.error as unknown) === 'access_ended') return null;
  expect([status, body.result?.isError ?? false]).toEqual([200, false]);
  return (body.result!.structuredContent as { access: Access }).access;
}

/** The website and a pass must give this role the access written by hand, and a role with none gets no pass. */
async function sameAnswer(app: ProofApp, role: Role): Promise<void> {
  const website = await app.signedIn(role, accessNow);
  expect(website).toEqual(expected[role]);
  const pass = await passFor(app, role);
  if (expected[role] === null) {
    expect(pass).toBeNull();
    return;
  }
  expect(pass).not.toBeNull();
  const assistant = await throughPass(app, pass!);
  expect(assistant).toEqual(website);
  expect(assistant).toEqual(expected[role]);
}

/** Tools listed to any of the made-up people that have no case in `tools.proof.test.ts`. A new tool adds its cases there. */
const CASED = [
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
const SHARED_TOOL = /^[a-z]+_(?:guide|change_status)$/;
async function withoutCase(app: ProofApp): Promise<string[]> {
  const missing = new Set<string>();
  for (const role of ROLES) {
    const pass = await passFor(app, role);
    if (!pass) continue;
    const listed = (await rpc(app, pass, 'tools/list')).body.result!.tools as { name: string }[];
    for (const { name } of listed) if (!SHARED_TOOL.test(name) && !CASED.includes(name)) missing.add(name);
  }
  return [...missing];
}

const realFetch = globalThis.fetch;
const SETTINGS = ['APP_MCP', 'APP_MCP_STEPS', 'AUTH0_BASE_URL'] as const;

beforeAll(() => {
  process.env.AUTH0_BASE_URL = ORIGIN;
  process.env.APP_MCP = 'on';
  process.env.APP_MCP_STEPS = '1,2,3,4,5,6,7,8,9';
});
afterAll(() => {
  for (const name of SETTINGS) delete process.env[name];
});

// One suite, so one redis-server: the app's Redis client connects once and stays with it.
redisSuite('the role proof', () => {
  let rock: ReturnType<typeof roleRock>;
  let app: ProofApp;

  beforeEach(() => {
    rock = roleRock();
    app = probeApp(rock);
    globalThis.fetch = rock.fetchFake as typeof fetch;
    for (const method of ['log', 'info', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it('proves the kit’s own example on the committed copy of the shared code', async () => {
    await proveExample(kernel, runsheetPorts().redis);
  }, 240_000);

  it('has an expectation for every role, and the people every proof includes', () => {
    expect(Object.keys(expected).sort()).toEqual([...ROLES].sort());
    expect(ROLES).toEqual(expect.arrayContaining([...SPECIAL_PEOPLE]));
    expect(ROLES).toHaveLength(17);
  });

  it.each(ROLES)('%s: the website and a pass give the same access', async (role) => {
    await sameAnswer(app, role);
  });

  it('refuses the next fresh call once the role is taken away', async () => {
    const pass = (await passFor(app, 'role-taken-away'))!;
    expect(await throughPass(app, pass)).toEqual(expected['role-taken-away']);
    expect((await callTool(app, pass, 'runsheet_probe_fresh', {})).status).toBe(200);

    await app.takeRoleAway('role-taken-away');

    const fresh = await callTool(app, pass, 'runsheet_probe_fresh', {});
    expect([fresh.status, fresh.body.error]).toEqual([403, 'access_ended']);
    expect(await passFor(app, 'role-taken-away')).toBeNull();
  });

  describe('fails on a deliberate mistake in what a pass resolves to', () => {
    it('one extra campus', async () => {
      const real = runsheetPorts();
      const broken = probeApp(rock, {
        ...real,
        resolve: async (grant, fresh) => {
          const answer = await real.resolve(grant, fresh);
          if (!answer.ok) return answer;
          const { access } = answer.session;
          return { ok: true, session: { ...answer.session, access: { ...access, runsheetCampuses: [...access.runsheetCampuses!, 'SEL'] } } };
        },
      });
      await expect(sameAnswer(broken, 'campus-editor')).rejects.toThrow('toEqual');
    });

    it('the person’s other ids left out', async () => {
      const real = runsheetPorts();
      const broken = probeApp(rock, { ...real, resolve: (grant, fresh) => real.resolve({ ...grant, personIds: [grant.personId] }, fresh) });
      await expect(sameAnswer(broken, 'kids-team-member')).rejects.toThrow('toEqual');
    });
  });

  it('fails when a tool is added to the app without a case', async () => {
    expect(await withoutCase({ ...app, mcp: appMcp().mcp })).toEqual([]);
    // The same check, on an app that does have tools.
    expect(await withoutCase(app)).toEqual(['runsheet_probe_access', 'runsheet_probe_fresh']);
  });
});
