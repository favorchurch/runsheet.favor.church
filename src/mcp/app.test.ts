import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { callerSession, runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getServerSession } from '@/auth0-hooks/server/getServerSession';
import { kidsTeamOf, rosteredVolunteer, viewerOf } from '@/lib/v3/services/testSessions';
import { channelRosterKey } from '@/lib/rosterAccess';
import { rockFetch } from '@/server-actions/internal/rockFetch';
import { rockResolveAccess } from '@/server-actions/internal/rockResolveAccess';
import { handleMcp } from './app';
import { servicesAnswer } from './order';
import { fakeRock, ITEMS, NOW, SUNDAY, token } from './testRock';

jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  ROCK_API_URL: 'https://rock.example.test/api',
  ROCK_API_KEY: 'app-key',
}));
jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: jest.fn(async () => null) }));
jest.mock('@/server-actions/internal/rockResolveAccess', () => ({ rockResolveAccess: jest.fn() }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: async () => ({ hit: false }),
  writeRockObjectCache: async () => undefined,
  bustRockObjectCache: async () => undefined,
}));

const MNL = token('mnl');
const BNE = token('bne');
const KIDS_TEAM = token('kids');
const ROSTERED = token('rostered');
const OUTSIDER = token('outsider');
const INACTIVE = token('inactive');
const PEOPLE = { [MNL]: 1, [BNE]: 2, [KIDS_TEAM]: 3, [ROSTERED]: 4, [OUTSIDER]: 5, [INACTIVE]: 6 };
const SESSIONS: Record<number, object> = {
  1: viewerOf('MNL'),
  2: viewerOf('BNE'),
  3: kidsTeamOf('MNL'),
  4: rosteredVolunteer([channelRosterKey(SUNDAY) ?? '']),
  5: { rolesMap: {}, access: { campusIds: [], runsheetCampuses: [], runsheetEditCampuses: [] } },
};

let rock: ReturnType<typeof fakeRock>;
let items = ITEMS;
const realFetch = globalThis.fetch;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  items = ITEMS;
  rock = fakeRock(PEOPLE, () => items);
  globalThis.fetch = rock.fetchFake as typeof fetch;
  jest.mocked(rockResolveAccess).mockImplementation(async ([id]) => ({ contact: { id: id === 6 ? 0 : id }, ...(SESSIONS[id] ?? SESSIONS[1]) }) as never);
  for (const level of ['warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const send = (bearer: string | null, method: string, params?: unknown) =>
  handleMcp(
    new Request('https://runsheet.example.test/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
type Answer = { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, any>; _meta: Record<string, any> };
async function call(bearer: string, name: string, args: Record<string, unknown> = {}): Promise<Answer> {
  const response = await send(bearer, 'tools/call', { name, arguments: args });
  expect(response.status).toBe(200);
  return ((await response.json()) as { result: Answer }).result;
}
const names = async (bearer: string, args = {}) =>
  (await call(bearer, 'runsheet_services', args)).structuredContent.services.map((service: { name: string }) => service.name);

describe('who is calling', () => {
  it.each([
    ['nothing', null],
    ['something that is not a sign-in token', 'app-key'],
    ['an expired token', token('mnl', 1)],
  ])('refuses %s without asking Rock', async (_name, bearer) => {
    expect((await send(bearer, 'tools/list')).status).toBe(401);
    expect(rock.requests).toEqual([]);
  });

  it('refuses a token Rock does not know', async () => {
    expect((await send(token('stranger'), 'tools/list')).status).toBe(401);
    expect(rockResolveAccess).not.toHaveBeenCalled();
  });

  it('refuses a person with no runsheets, and one Rock no longer has active', async () => {
    expect((await send(OUTSIDER, 'tools/list')).status).toBe(403);
    expect((await send(INACTIVE, 'tools/list')).status).toBe(403);
  });

  it('answers an outage as an outage, not a refusal', async () => {
    globalThis.fetch = (async () => new Response('down', { status: 502 })) as typeof fetch;
    expect((await send(MNL, 'tools/list')).status).toBe(503);
  });

  it("sends the person's token only to ask who they are, and never the app's cookie session", async () => {
    await call(MNL, 'runsheet_order', { serviceId: 101 });
    const withToken = rock.requests.filter(({ bearer }) => bearer !== null);
    expect(withToken).toEqual([{ method: 'GET', path: '/People/GetCurrentPerson', bearer: MNL, key: null }]);
    expect(rock.requests.every(({ method }) => method === 'GET')).toBe(true);
    expect(getServerSession).not.toHaveBeenCalled();
  });

  it('works out access again on every call, so a removed team stops the next one', async () => {
    await call(MNL, 'runsheet_order', { serviceId: 101 });
    expect(rockResolveAccess).toHaveBeenLastCalledWith([1], undefined, { noCache: true });
    jest.mocked(rockResolveAccess).mockResolvedValue({ contact: { id: 1 }, ...SESSIONS[5] } as never);
    expect((await send(MNL, 'tools/call', { name: 'runsheet_order', arguments: { serviceId: 101 } })).status).toBe(403);
  });

  it('keeps two people apart when they call at the same time', async () => {
    const [mnl, bne] = await Promise.all([names(MNL), names(BNE)]);
    expect(mnl).toEqual(['MNL Crowne']);
    expect(bne).toEqual(['BNE Central']);
    expect(callerSession()).toBeUndefined();
  });

  it('cannot write to Rock', async () => {
    await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, async () => {
      for (const method of ['POST', 'PATCH', 'PUT', 'DELETE'] as const) {
        await expect(rockFetch('/ContentChannelItems/11', method, undefined, {}, false, undefined, true)).rejects.toThrow('not available on this path');
      }
    });
    expect(rock.requests).toEqual([]);
  });
});

describe('the services a person may choose', () => {
  it('lists only what the app would list: own campus, no team-only service, template or past service', async () => {
    expect(await names(MNL)).toEqual(['MNL Crowne']);
    expect((await names(KIDS_TEAM)).sort()).toEqual(['MNL Crowne', 'MNL Kids Crowne']);
    expect(await names(ROSTERED)).toEqual(['MNL Crowne']);
  });

  it('never names a hidden service, even when asked for it', async () => {
    const answer = await call(MNL, 'runsheet_services', { query: 'Kids' });
    expect(answer.structuredContent).toEqual({ services: [] });
    expect(answer.content[0].text).toBe('No upcoming services match. Clear a filter to see more.');
    expect(await names(MNL, { campus: 'BNE' })).toEqual([]);
  });

  it('answers a campus row with the same fields as before', async () => {
    const answer = await call(MNL, 'runsheet_services');
    expect(answer.structuredContent).toEqual({
      services: [
        { serviceId: 101, name: 'MNL Crowne', campus: 'MNL', date: '2026-12-27', time: '10AM', group: 'Later', youServe: false },
      ],
    });
  });

  it('prints the row’s own date and time, and what the name says for an undated one', () => {
    const row = { id: 7, name: 'Global Night', campus: null, flags: { youServe: false } };
    const answer = servicesAnswer(
      [
        {
          key: 'later',
          label: 'Later',
          services: [
            { ...row, title: 'Global Night // December 27, 2026 // 11PM', date: '2026-12-28', time: '1AM' },
            { ...row, id: 8, title: 'MNL Sometime // TBD // 10AM', date: null, time: '10AM' },
          ],
        },
      ] as never,
      [],
      {},
    );
    expect(answer.text).toBe(
      'Later\n- Global Night, Mon, Dec 28, 2026, 1AM [serviceId 7]\n- Global Night, TBD, 10AM [serviceId 8]',
    );
    expect((answer.screen as { groups: { rows: { meta: string }[] }[] }).groups[0].rows.map(({ meta }) => meta)).toEqual([
      'Mon, Dec 28, 2026, 1AM',
      'TBD, 10AM',
    ]);
  });

  it('groups them, and each row opens the order', async () => {
    const answer = await call(MNL, 'runsheet_services');
    expect(answer.content[0].text).toBe('Later\n- MNL Crowne, Sun, Dec 27, 2026, 10AM [serviceId 101]');
    expect(answer._meta['church.favor/screen'].groups[0].rows[0].open).toEqual({ tool: 'runsheet_order', args: { serviceId: 101 } });
  });
});

describe('the order of one service', () => {
  it('gives titles, starts and lengths, and nothing else that is on the runsheet', async () => {
    const answer = await call(MNL, 'runsheet_order', { serviceId: 101 });
    expect(answer.content[0].text).toBe(
      [
        'MNL Crowne [serviceId 101]',
        'Sun, Dec 27, 2026, 10AM · 9:00 AM to 10:56 AM',
        '1. 9:00 AM Call time (60 min) [segmentId 11]',
        '2. 10:00 AM Worship & prayer (20 min) [segmentId 12]',
        '3. 10:20 AM Message (35:30) [segmentId 13]',
      ].join('\n'),
    );
    expect(Object.keys(answer.structuredContent.segments[0]).sort()).toEqual(['minutes', 'now', 'position', 'segmentId', 'start', 'title']);
    const everything = JSON.stringify(answer);
    expect(everything).not.toContain('PRIVATE');
    expect(everything).not.toContain('Roster');
  });

  it('selects an item and says what follows', async () => {
    const answer = await call(MNL, 'runsheet_order', { serviceId: 101, segmentId: 12 });
    expect(answer.structuredContent.selected).toEqual({ segmentId: 12, position: 2, title: 'Worship & prayer', start: '10:00 AM', minutes: 20 });
    expect(answer.structuredContent.next).toEqual({ segmentId: 13, position: 3, title: 'Message', start: '10:20 AM', minutes: 35.5 });
    expect(answer._meta['church.favor/screen'].selected).toBe('12');
    const last = await call(MNL, 'runsheet_order', { serviceId: 101, segmentId: 13 });
    expect(last.structuredContent.next).toBeNull();
    expect(last.content[0].text).toContain('Nothing follows. This is the last item.');
  });

  it('reads the order again each time, and says when the selected item has gone', async () => {
    await call(MNL, 'runsheet_order', { serviceId: 101, segmentId: 12 });
    items = ITEMS.filter(({ Id }) => Id !== 12);
    const answer = await call(MNL, 'runsheet_order', { serviceId: 101, segmentId: 12 });
    expect(answer.structuredContent.segments.map((segment: { segmentId: number }) => segment.segmentId)).toEqual([11, 13]);
    expect(answer.structuredContent.selected).toBeUndefined();
    expect(answer.content[0].text).toContain('That item is no longer in this runsheet.');
  });

  it('marks the item happening now, on the campus clock', async () => {
    jest.setSystemTime(new Date('2026-12-27T02:05:00Z'));
    const answer = await call(MNL, 'runsheet_order', { serviceId: 101 });
    expect(answer.structuredContent.segments.filter((segment: { now: boolean }) => segment.now)).toMatchObject([{ title: 'Worship & prayer' }]);
  });

  it('opens the one service a rostered volunteer serves at, and no other', async () => {
    expect((await call(ROSTERED, 'runsheet_order', { serviceId: 101 })).isError).toBeUndefined();
    expect((await call(ROSTERED, 'runsheet_order', { serviceId: 105 })).content[0].text).toBe('Runsheet not found.');
  });

  it('gives one answer for another campus, a team-only service, a template and an id that never was', async () => {
    const answers = [];
    for (const serviceId of [102, 103, 104, 999]) answers.push(await call(MNL, 'runsheet_order', { serviceId }));
    for (const answer of answers) expect(answer).toEqual({ isError: true, content: [{ type: 'text', text: 'Runsheet not found.' }] });
  });

  it('says only that Runsheet could not be read when Rock fails', async () => {
    const healthy = rock.fetchFake;
    globalThis.fetch = (async (url: string, init?: RequestInit) =>
      String(url).includes('/ContentChannelItems') ? new Response('SQL detail', { status: 500 }) : healthy(url, init)) as typeof fetch;
    const answer = await call(MNL, 'runsheet_order', { serviceId: 101 });
    expect(answer).toEqual({ isError: true, content: [{ type: 'text', text: 'Runsheet could not be read just now. Try again in a moment.' }] });
  });

  it.each([{}, { serviceId: '101' }, { serviceId: 0 }, { serviceId: 101, segmentId: 1.5 }, { serviceId: 101, notes: true }])('refuses %j', async (args) => {
    const answer = await call(MNL, 'runsheet_order', args);
    expect(answer.isError).toBe(true);
    expect(rock.requests.map(({ path }) => path)).toEqual(['/People/GetCurrentPerson']);
  });
});

it('offers two tools, both read-only', async () => {
  const { result } = (await (await send(MNL, 'tools/list')).json()) as { result: { tools: { name: string; annotations: object }[] } };
  expect(result.tools.map(({ name }) => name)).toEqual(['runsheet_services', 'runsheet_order']);
  for (const tool of result.tools) expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
});
