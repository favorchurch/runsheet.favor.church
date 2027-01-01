import { afterAll, afterEach, beforeAll, beforeEach, expect, it, jest } from '@jest/globals';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as confirmRoute from '@/app/connect-ai/confirm/[id]/route';
import { callTool, openPage, passFor, pressPage, rpc, type Page } from './kernel/app-mcp-proof';
import { askingApp, FIRST, madeUpChanges, ORIGIN, SECOND, userOf as mockUserOf } from './testAsking';
import { PEOPLE, type Role } from './testPeople';
import { redisSuite } from './testRedis';
import { roleRock } from './testRock';

/**
 * A change from the question to the yes, through the real address of the confirm page and the app's own sign-in. The
 * tools, the records they change and Rock are made up. Redis is real.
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

const MINUTE = 60_000;
const ASKER: Role = 'campus-editor';
const realFetch = globalThis.fetch;
const SETTINGS = ['APP_MCP', 'APP_MCP_STEPS', 'AUTH0_BASE_URL'] as const;

beforeAll(() => {
  process.env.AUTH0_BASE_URL = ORIGIN;
  process.env.APP_MCP = 'on';
});
afterAll(() => {
  for (const name of SETTINGS) delete process.env[name];
});

redisSuite('a change that needs a yes', () => {
  let rock: ReturnType<typeof roleRock>;
  let kit: ReturnType<typeof madeUpChanges>;
  let skew: number;

  beforeEach(() => {
    process.env.APP_MCP_STEPS = '1,2';
    rock = roleRock();
    kit = madeUpChanges();
    skew = 0;
    globalThis.fetch = rock.fetchFake as typeof fetch;
    for (const method of ['log', 'info', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.restoreAllMocks();
  });

  const makeApp = () =>
    askingApp(
      {
        signedIn: (person, work) => mockSignedIn.run(person, work),
        takeRoleAway: (role) => rock.takeRoleAway(PEOPLE[role as Role].id),
      },
      { ports: kit.ports(), tools: kit.tools, now: () => Date.now() + skew },
    );

  /** Asks for the change as this person's assistant. Nothing has changed after it. */
  async function asked(app = makeApp(), activity = FIRST, person: Role = ASKER) {
    const pass = (await passFor(app, person))!;
    const { body } = await callTool(app, pass, 'runsheet_test_ask', { id: activity });
    const id = String((body.result!.structuredContent as { changeId: string }).changeId);
    expect(JSON.stringify(body.result)).toContain(`${ORIGIN}/connect-ai/confirm/${id}`);
    expect(kit.writes).toEqual([]);
    const state = async () =>
      ((await callTool(app, pass, 'runsheet_change_status', { change: id })).body.result!.structuredContent as { state: string }).state;
    return { app, pass, id, person, state };
  }
  type Asked = Awaited<ReturnType<typeof asked>>;
  const open = ({ app, id, person }: Asked) => openPage(app, person, id);
  const press = ({ app, id, person }: Asked, page: Page, more = {}) => pressPage(app, person, id, page, more);
  const WRITTEN = [`PATCH ContentChannelItems/${FIRST}`];

  it('runs once after Confirm, and a second yes gives the first result', async () => {
    const change = await asked();
    const page = await open(change);
    expect([page.status, kit.writes]).toEqual([200, []]);
    const done = await press(change, page);
    expect([done.status, done.html]).toEqual([200, expect.stringContaining('Done.')]);
    expect(kit.writes).toEqual(WRITTEN);
    expect(await change.state()).toBe('done');
    expect((await press(change, page)).html).toContain('Done.');
    expect((await open(change)).form).toBeNull();
    expect(kit.writes).toEqual(WRITTEN);
  });

  it('runs once for two yeses at the same moment', async () => {
    const change = await asked();
    const page = await open(change);
    await Promise.all([press(change, page), press(change, page)]);
    expect([kit.writes, await change.state()]).toEqual([WRITTEN, 'done']);
  });

  it('changes nothing after Cancel', async () => {
    const change = await asked();
    const page = await open(change);
    expect((await press(change, page, { decision: 'cancel' })).html).toContain('Cancelled');
    expect((await press(change, page)).html).toContain('Cancelled');
    expect([await change.state(), kit.writes]).toEqual(['cancelled', []]);
  });

  it('sends somebody signed out to sign in, and back to the page', async () => {
    const change = await asked();
    const at = `/connect-ai/confirm/${change.id}`;
    const visit = (person: Role | null, path: string) =>
      change.app.signedIn(person, () => change.app.confirm(new Request(`${ORIGIN}${path}`), change.id));
    const out = await visit(null, at);
    expect([out.status, out.headers.get('location')]).toEqual([302, `${ORIGIN}/api/auth/login?returnTo=${encodeURIComponent(`${at}?back=1`)}`]);
    const back = await visit(ASKER, `${at}?back=1`);
    expect([back.status, back.headers.get('location')]).toEqual([302, `${ORIGIN}${at}`]);
    expect((await visit(ASKER, at)).status).toBe(200);
    // Still signed out after that: no way round and round.
    expect((await visit(null, `${at}?back=1`)).status).toBe(403);
    // A yes of somebody signed out goes nowhere.
    expect((await pressPage(change.app, null, change.id, await open(change))).status).toBe(303);
    expect(kit.writes).toEqual([]);
  });

  it('shows another person nothing of it, and takes no yes from them', async () => {
    const change = await asked();
    const page = await open(change);
    const others = { ...change, person: 'global-editor' as const };
    for (const answer of [await open(others), await press(others, page)]) {
      expect([answer.status, answer.html]).toEqual([403, expect.stringContaining('This was asked by someone else')]);
      expect(answer.html).not.toContain('Made-up title');
    }
    expect([await change.state(), kit.writes]).toEqual(['waiting', []]);
  });

  it('changes nothing ten minutes after the page was last shown', async () => {
    const change = await asked();
    const page = await open(change);
    skew = 11 * MINUTE;
    const late = await press(change, page);
    expect([late.status, late.html]).toEqual([410, expect.stringContaining('This request has expired')]);
    expect(kit.writes).toEqual([]);
  });

  it('changes nothing thirty minutes after it was asked, however often the page was shown', async () => {
    const change = await asked();
    let page = await open(change);
    for (const minutes of [9, 18, 27]) {
      skew = minutes * MINUTE;
      page = await open(change);
      expect(page.status).toBe(200);
    }
    skew = 31 * MINUTE;
    expect((await press(change, page)).status).toBe(410);
    expect(kit.writes).toEqual([]);
  });

  it('takes no yes to an older version, and its own yes for the new one', async () => {
    const change = await asked();
    const older = await open(change);
    kit.titles.set(FIRST, 'Made-up title of a colleague');
    const newer = await open(change);
    expect(newer.html).toContain('Made-up title of a colleague');
    expect((await press(change, older)).status).toBe(409);
    expect(kit.writes).toEqual([]);
    expect((await press(change, newer)).html).toContain('Done.');
    expect(kit.writes).toEqual(WRITTEN);
  });

  it('shows a new preview when it changed after the page was opened', async () => {
    const change = await asked();
    const page = await open(change);
    kit.titles.set(FIRST, 'Made-up title of a colleague');
    const answer = await press(change, page);
    expect(answer.html).toContain('This changed since you looked.');
    expect(kit.writes).toEqual([]);
    expect((await press(change, answer)).html).toContain('Done.');
  });

  it('changes nothing while somebody else holds its lock, and runs on the next press', async () => {
    const change = await asked();
    const page = await open(change);
    kit.held.add(`ContentChannelItems/${FIRST}`);
    const busy = await press(change, page);
    expect([busy.status, kit.writes]).toEqual([409, []]);
    kit.held.clear();
    expect((await press(change, busy)).html).toContain('Done.');
  });

  it.each([['another origin', 'https://other.example.test'], ['no origin', null]])('takes no yes from %s', async (_what, origin) => {
    const change = await asked();
    expect((await press(change, await open(change), { origin })).status).toBe(403);
    expect([await change.state(), kit.writes]).toEqual(['waiting', []]);
  });

  it('takes no yes with a wrong token, one of another change, or one from another browser', async () => {
    const change = await asked();
    const other = await asked(change.app, SECOND);
    const page = await open(change);
    const { token } = (await open(other)).form!.fields;
    for (const more of [{ fields: { token: 'made-up' } }, { fields: { token } }, { fields: { token: '' } }, { cookie: 'a=b' }]) {
      const answer = await press(change, page, more);
      expect([403, 409]).toContain(answer.status);
      expect([more, answer.html.includes('Done.')]).toEqual([more, false]);
    }
    expect([await change.state(), kit.writes]).toEqual(['waiting', []]);
  });

  it('takes nothing that arrives at /mcp for a yes, nor the pass of the assistant at the page', async () => {
    const { app, pass, id, state } = await asked();
    const call = (params: Record<string, unknown>, modern = false) => rpc(app, pass, 'tools/call', params, modern);
    const same = { name: 'runsheet_test_ask', arguments: { id: FIRST } };
    for (const extra of [{ confirm: true }, { yes: true }, { decision: 'confirm' }, { change: id }]) {
      await call({ ...same, arguments: { ...same.arguments, ...extra } });
    }
    for (const name of ['runsheet_confirm', 'runsheet_change_confirm', 'runsheet_change_status']) {
      await call({ name, arguments: { change: id, decision: 'confirm' } });
    }
    const question = (await call(same, true)).body.result!;
    expect(question.resultType).toBe('input_required');
    for (const action of ['accept', 'confirm', 'yes']) {
      const inputResponses = { review: { action, content: { decision: 'confirm', confirm: true } } };
      await call({ ...same, requestState: question.requestState, inputResponses }, true);
      await call({ ...same, inputResponses });
    }
    const headers = { authorization: `Bearer ${pass}` };
    expect((await openPage(app, null, id, { headers })).status).toBe(403);
    const page = await openPage(app, ASKER, id);
    expect((await pressPage(app, ASKER, id, page, { headers })).status).toBe(403);
    expect([await state(), kit.writes]).toEqual(['waiting', []]);
  });

  it('changes nothing when the role was taken away before the yes', async () => {
    const change = await asked(makeApp(), FIRST, 'role-taken-away');
    const page = await open(change);
    await change.app.takeRoleAway('role-taken-away');
    const answer = await press(change, page);
    expect([answer.status, answer.html]).toEqual([403, expect.stringContaining('This can no longer be done.')]);
    expect(kit.writes).toEqual([]);
  });

  it('says an outage while Rock cannot be read, and the change waits on', async () => {
    const change = await asked();
    const page = await open(change);
    rock.broken.add('/GroupMembers');
    expect((await open(change)).status).toBe(503);
    expect((await press(change, page)).status).toBe(503);
    rock.broken.clear();
    expect([await change.state(), kit.writes]).toEqual(['waiting', []]);
    expect((await press(change, await open(change))).html).toContain('Done.');
  });

  it('knows nothing of an id that was never asked, and takes only GET and POST', async () => {
    const { app } = await asked();
    for (const id of ['a'.repeat(32), 'made-up', '..']) expect((await openPage(app, ASKER, id)).status).toBe(410);
    for (const method of ['HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const) {
      const answer = await confirmRoute[method](new Request(`${ORIGIN}/connect-ai/confirm/x`, { method }), { params: Promise.resolve({ id: 'x' }) });
      expect([method, answer.status, answer.headers.get('allow')]).toEqual([method, 405, 'GET, POST']);
    }
  });
});
