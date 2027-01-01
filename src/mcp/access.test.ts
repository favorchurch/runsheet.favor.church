import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { handleMcp } from './app';
import { fakeRock, groupsAsked, NOW, token } from './testRock';

/** The app's own access rules, end to end, for people known only by their sign-in token. */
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

const STAFF = token('staff');
const VOLUNTEER = token('volunteer');
const NOBODY = token('nobody');
const realFetch = globalThis.fetch;
let brokenPath = '';

/** Staff in Manila (org unit 32893), and a volunteer on no team who is rostered for Sunday 27 December, 10 AM. */
function memberships(path: string, filter: string): unknown[] | undefined {
  const person = Number(/(?:Person)?Id eq (\d+)/.exec(filter)?.[1]);
  switch (path) {
    case '/People':
      return [{ Id: person, FirstName: 'Test', LastName: 'Person', PrimaryCampusId: 1, RecordStatusValueId: 3 }];
    case '/GroupMembers':
      return person === 1 ? [{ Id: 1, GroupId: 900, GroupRoleId: 1, GroupTypeId: 28, GroupMemberStatus: 1 }] : [];
    case '/Groups':
      return filter.startsWith('GroupTypeId eq 28') ? [{ Id: 900, GroupTypeId: 28, Name: 'Team', ParentGroupId: 32893 }] : groupsAsked(filter);
    case '/PersonAlias':
      return person === 2 ? [{ Id: 20 }] : [];
    case '/Attendances':
      return [{ OccurrenceId: 30, CampusId: 1, StartDateTime: '2026-12-27T10:00:00' }];
    case '/AttendanceOccurrences':
      return [{ Id: 30, ScheduleId: 40, OccurrenceDate: '2026-12-27T00:00:00', GroupId: 70 }];
    default:
      return undefined;
  }
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  brokenPath = '';
  const rock = fakeRock({ [STAFF]: 1, [VOLUNTEER]: 2, [NOBODY]: 3 });
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/api/, '');
    if (path === brokenPath) return new Response('down', { status: 500 });
    const rows = memberships(path, url.searchParams.get('$filter') ?? '');
    return rows ? new Response(JSON.stringify(rows)) : rock.fetchFake(input, init);
  }) as typeof fetch;
  for (const level of ['warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function services(bearer: string) {
  const response = await handleMcp(
    new Request('https://runsheet.example.test/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'runsheet_services', arguments: {} } }),
    }),
  );
  if (!response.ok) return response.status;
  const { result } = (await response.json()) as { result: { structuredContent: { services: { name: string }[] } } };
  return result.structuredContent.services.map(({ name }) => name).sort();
}

it('gives staff their campus, a rostered volunteer the one service they serve at, and anyone else nothing', async () => {
  expect(await services(STAFF)).toEqual(['MNL Crowne', 'MNL Kids Crowne']);
  expect(await services(VOLUNTEER)).toEqual(['MNL Crowne']);
  expect(await services(NOBODY)).toBe(403);
  expect(console.warn).not.toHaveBeenCalled();
});

it('says it could not check, rather than no, when the roster cannot be read', async () => {
  brokenPath = '/Attendances';
  expect(await services(VOLUNTEER)).toBe(503);
  expect(await services(STAFF)).toEqual(['MNL Crowne', 'MNL Kids Crowne']);
});
