import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { globalRunsheetGuid } from '@/lib/v3/global/identity';
import { handleMcp } from './app';
import { fakeRock, NOW, roleRock, token } from './testRock';

/**
 * Global runsheets through the Runsheet connector (runsheet 543 C), with the app's own access rules,
 * for made-up people known only by their sign-in token.
 */
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  ROCK_API_URL: 'https://rock.example.test/api',
  ROCK_API_KEY: 'app-key',
}));
jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: jest.fn(async () => null) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: async () => ({ hit: false }),
  writeRockObjectCache: async () => undefined,
  bustRockObjectCache: async () => undefined,
}));

/** A Manila Ministry Team member (sees the campus, edits nothing) and a volunteer rostered on Sunday 27 December. */
const VIEWER = token('team-member');
const ROSTERED = token('rostered-viewer');
const PEOPLE_BY_TOKEN = { [VIEWER]: 211, [ROSTERED]: 206 };
const SECRET = 'SECRET sermon outline';

const channel = (Id: number, Name: string, date: string | null, ForeignId: number | null = null) => ({
  Id,
  Name,
  Guid: date ? globalRunsheetGuid(801, date) : `00000000-0000-4000-8000-${String(Id).padStart(12, '0')}`,
  ForeignId,
});
const CHANNELS = [
  channel(101, 'MNL Crowne // Dec 27, 2026 // 10AM', null),
  channel(108, 'Global Prayer Night // December 27, 2026 // 6PM', '2026-12-27'),
  channel(109, 'Global Half Made // December 27, 2026 // 6PM', null, 424242),
];
const ITEMS = [
  {
    Id: 11,
    Order: 1,
    Title: 'Welcome',
    AttributeValues: { ACTIVITYTITLE: { Value: 'Welcome' }, DURATION: { Value: '10' }, PREACHERNOTES: { Value: SECRET } },
  },
];
const ATTRIBUTES = [
  { Id: 1, Key: 'ACTIVITYTITLE', Name: 'Activity', FieldTypeId: 1 },
  { Id: 4, Key: 'PREACHERNOTES', Name: 'Preacher notes', FieldTypeId: 1 },
];

const realFetch = globalThis.fetch;
let writes: string[] = [];

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  writes = [];
  const signIn = fakeRock(PEOPLE_BY_TOKEN);
  const memberships = roleRock();
  const json = (body: unknown) => new Response(JSON.stringify(body));
  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/api/, '');
    if ((init.method ?? 'GET') !== 'GET') writes.push(`${init.method} ${path}`);
    if (path === '/People/GetCurrentPerson') return signIn.fetchFake(input, init);
    if (path === '/ContentChannels') return json(CHANNELS);
    const one = /^\/ContentChannels\/(\d+)$/.exec(path);
    if (one) {
      const found = CHANNELS.find(({ Id }) => Id === Number(one[1]));
      if (!found) return new Response('missing', { status: 404 });
      return json({ ...found, ContentChannelTypeId: 13, AttributeValues: { PreacherNotes: { Value: SECRET } } });
    }
    if (path === '/ContentChannelItems') return json(ITEMS);
    if (path === '/Attributes') return json(ATTRIBUTES);
    return memberships.fetchFake(input);
  }) as typeof fetch;
  for (const level of ['warn', 'error', 'info'] as const) jest.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function call(bearer: string, name: string, args: Record<string, unknown> = {}) {
  const response = await handleMcp(
    new Request('https://runsheet.example.test/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { result: { isError?: boolean; content: unknown; structuredContent?: any } }).result;
}

const services = async (bearer: string, args: Record<string, unknown> = {}) =>
  (await call(bearer, 'runsheet_services', args)).structuredContent.services as { serviceId: number; date: string; time: string }[];

describe('C1: the connector gives a campus viewer the Global runsheet, read only', () => {
  it('C1 connector: it is listed on the asked campus’s clock and can be read', async () => {
    expect((await services(VIEWER)).map(({ serviceId }) => serviceId)).toEqual([101, 108]);
    expect(await services(VIEWER, { campus: 'BNE' })).toEqual([expect.objectContaining({ serviceId: 108, date: '2026-12-27', time: '8PM' })]);
    expect(await services(VIEWER, { campus: 'SEL' })).toEqual([expect.objectContaining({ serviceId: 108, time: '7PM' })]);

    const order = await call(VIEWER, 'runsheet_order', { serviceId: 108 });
    expect(order.isError).toBeFalsy();
    expect(order.structuredContent.segments).toEqual([expect.objectContaining({ title: 'Welcome' })]);
    expect(writes).toEqual([]);
  });

  it('limit, through the connector: no preacher notes', async () => {
    const order = await call(VIEWER, 'runsheet_order', { serviceId: 108 });
    expect(order.isError).toBeFalsy();
    expect(JSON.stringify(order)).not.toContain(SECRET);
    expect(JSON.stringify(await call(VIEWER, 'runsheet_services'))).not.toContain(SECRET);
  });

  it('limit: a person who only sees the one service they are rostered on gains nothing', async () => {
    expect((await services(ROSTERED)).map(({ serviceId }) => serviceId)).toEqual([101]);
    expect((await call(ROSTERED, 'runsheet_order', { serviceId: 108 })).isError).toBe(true);
  });

  it('limit, through the connector: a half-made Global runsheet is neither listed nor read', async () => {
    expect((await services(VIEWER)).map(({ serviceId }) => serviceId)).not.toContain(109);
    expect((await call(VIEWER, 'runsheet_order', { serviceId: 109 })).isError).toBe(true);
  });
});
