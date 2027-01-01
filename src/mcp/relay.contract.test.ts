import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { POST } from '@/app/mcp/route';
import { fakeRock, groupsAsked, NOW, token } from './testRock';

/**
 * What an assistant that is connected today is answered at POST /mcp, byte for byte: the status, the headers and the
 * body text. The expected texts are written out here. A change to any of them is a change those assistants see.
 */
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  ROCK_API_URL: 'https://rock.example.test/api',
  ROCK_API_KEY: 'app-key',
}));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: async () => ({ hit: false }),
  writeRockObjectCache: async () => undefined,
  bustRockObjectCache: async () => undefined,
}));

const STAFF = token('staff');
const realFetch = globalThis.fetch;

/** A made-up member of the Manila staff (org unit 32893). Everything else comes from the made-up Rock. */
function staffRows(path: string, filter: string): unknown[] | undefined {
  if (path === '/People') return [{ Id: 1, FirstName: 'Test', LastName: 'Person', PrimaryCampusId: 1, RecordStatusValueId: 3 }];
  if (path === '/GroupMembers') return [{ Id: 1, GroupId: 900, GroupRoleId: 1, GroupTypeId: 28, GroupMemberStatus: 1 }];
  if (path === '/Groups') {
    return filter.startsWith('GroupTypeId eq 28')
      ? [{ Id: 900, GroupTypeId: 28, Name: 'Team', ParentGroupId: 32893 }]
      : groupsAsked(filter);
  }
  return undefined;
}

beforeEach(() => {
  process.env.RUNSHEET_MCP_ENABLED = 'true';
  process.env.AUTH0_BASE_URL = 'https://runsheet.example.test';
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  const rock = fakeRock({ [STAFF]: 1 });
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    const rows = staffRows(url.pathname.replace(/^\/api/, ''), url.searchParams.get('$filter') ?? '');
    return rows ? new Response(JSON.stringify(rows)) : rock.fetchFake(input, init);
  }) as typeof fetch;
});
afterEach(() => {
  delete process.env.RUNSHEET_MCP_ENABLED;
  delete process.env.AUTH0_BASE_URL;
  delete process.env.APP_MCP;
  delete process.env.APP_MCP_STEPS;
  globalThis.fetch = realFetch;
  jest.useRealTimers();
});

async function post(bearer: string | null, method: string, params?: unknown) {
  const response = await POST(
    new Request('https://runsheet.example.test/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
}

const ANSWERED = { 'cache-control': 'no-store', 'content-type': 'application/json' };

const TOOLS_LIST = String.raw`{"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"runsheet_services","title":"Services in Runsheet","description":"Lists the upcoming services whose runsheet this person may see, grouped by today, this week and later. Use it to find a serviceId.","inputSchema":{"type":"object","properties":{"query":{"type":"string","maxLength":80,"description":"Words from the service name, date or time."},"campus":{"type":"string","enum":["MNL","BNE","SEL"],"description":"Only this campus."}},"additionalProperties":false},"annotations":{"title":"Services in Runsheet","readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},"_meta":{"ui":{"resourceUri":"ui://runsheet/order"},"ui/resourceUri":"ui://runsheet/order"}},{"name":"runsheet_order","title":"Order of a service","description":"Reads one service from Runsheet now: its items in order with planned start times and lengths. Give segmentId to select an item and learn what follows it. Notes, people and rosters are not included. Call it again to refresh.","inputSchema":{"type":"object","properties":{"serviceId":{"type":"integer","minimum":1,"description":"From runsheet_services."},"segmentId":{"type":"integer","minimum":1,"description":"An item from an earlier answer for the same service."}},"required":["serviceId"],"additionalProperties":false},"annotations":{"title":"Order of a service","readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},"_meta":{"ui":{"resourceUri":"ui://runsheet/order"},"ui/resourceUri":"ui://runsheet/order"}}]}}`;

const RESOURCES_LIST = String.raw`{"jsonrpc":"2.0","id":1,"result":{"resources":[{"uri":"ui://runsheet/order","name":"ui://runsheet/order","title":"Runsheet","mimeType":"text/html;profile=mcp-app","_meta":{"ui":{}}}]}}`;

const ORDER_OF_SERVICE = String.raw`{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"MNL Crowne [serviceId 101]\nSun, Dec 27, 2026, 10AM · 9:00 AM to 10:56 AM\n1. 9:00 AM Call time (60 min) [segmentId 11]\n2. 10:00 AM Worship & prayer (20 min) [segmentId 12]\n3. 10:20 AM Message (35:30) [segmentId 13]"}],"structuredContent":{"service":{"serviceId":101,"name":"MNL Crowne","when":"Sun, Dec 27, 2026, 10AM","start":"9:00 AM","end":"10:56 AM"},"segments":[{"segmentId":11,"title":"Call time","start":"9:00 AM","position":1,"minutes":60,"now":false},{"segmentId":12,"title":"Worship & prayer","start":"10:00 AM","position":2,"minutes":20,"now":false},{"segmentId":13,"title":"Message","start":"10:20 AM","position":3,"minutes":35.5,"now":false}],"readAt":"2026-12-26T02:00:00.000Z"},"_meta":{"church.favor/screen":{"title":"MNL Crowne","line":"Sun, Dec 27, 2026, 10AM · 9:00 AM to 10:56 AM","back":{"label":"Services","tool":"runsheet_services"},"groups":[{"rows":[{"id":"11","lead":"9:00 AM","title":"Call time","meta":"60 min","pick":{"says":"Selected in MNL Crowne: 1. Call time, 9:00 AM, 60 min [segmentId 11]. Next: Worship & prayer at 10:00 AM, 20 min.","note":"Next: Worship & prayer at 10:00 AM, 20 min.","ask":"What follows Call time in MNL Crowne?"}},{"id":"12","lead":"10:00 AM","title":"Worship & prayer","meta":"20 min","pick":{"says":"Selected in MNL Crowne: 2. Worship & prayer, 10:00 AM, 20 min [segmentId 12]. Next: Message at 10:20 AM, 35:30.","note":"Next: Message at 10:20 AM, 35:30.","ask":"What follows Worship & prayer in MNL Crowne?"}},{"id":"13","lead":"10:20 AM","title":"Message","meta":"35:30","pick":{"says":"Selected in MNL Crowne: 3. Message, 10:20 AM, 35:30 [segmentId 13]. Nothing follows. This is the last item.","note":"Nothing follows. This is the last item.","ask":"What follows Message in MNL Crowne?"}}]}],"empty":"This runsheet has no items yet.","refresh":{"tool":"runsheet_order","args":{"serviceId":101}},"link":{"label":"Open in Runsheet","href":"https://runsheet.example.test/services/101"}}}}}`;

const UNAUTHORIZED = {
  status: 401,
  headers: { ...ANSWERED, 'www-authenticate': 'Bearer' },
  body: String.raw`{"error":"unauthorized"}`,
};

/** The app's own tools never reach these assistants, whatever is open for its own sign-in. */
describe.each([
  ['shut', undefined],
  ['open', 'on'],
])('while the app’s own sign-in is %s', (_name, own) => {
  beforeEach(() => {
    if (!own) return;
    process.env.APP_MCP = own;
    process.env.APP_MCP_STEPS = '1,2,3,4';
  });

  it('lists exactly these two tools', async () => {
    expect(await post(STAFF, 'tools/list')).toEqual({ status: 200, headers: ANSWERED, body: TOOLS_LIST });
  });

  it('lists exactly this one resource', async () => {
    expect(await post(STAFF, 'resources/list')).toEqual({ status: 200, headers: ANSWERED, body: RESOURCES_LIST });
  });

  it('answers the order of a service', async () => {
    const answer = await post(STAFF, 'tools/call', { name: 'runsheet_order', arguments: { serviceId: 101 } });
    expect(answer).toEqual({ status: 200, headers: ANSWERED, body: ORDER_OF_SERVICE });
  });
});

it.each([
  ['no Authorization', null],
  ['a bearer Rock does not know', token('stranger')],
  ['an expired bearer', token('staff', 1)],
])('refuses a POST with %s', async (_name, bearer) => {
  expect(await post(bearer, 'tools/list')).toEqual(UNAUTHORIZED);
});
