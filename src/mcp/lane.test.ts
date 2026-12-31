import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { POST } from '@/app/mcp/route';
import { laneOf } from './lane';

const realFetch = globalThis.fetch;
const rock = jest.fn(async () => new Response('null', { status: 401 }));

beforeEach(() => {
  rock.mockClear();
  globalThis.fetch = rock as unknown as typeof fetch;
});
afterEach(() => {
  delete process.env.RUNSHEET_MCP_ENABLED;
  globalThis.fetch = realFetch;
});

/** Has the shape of a sign-in token that has not run out. */
const LIVE_TOKEN = `e30.${Buffer.from(JSON.stringify({ exp: 4_000_000_000 })).toString('base64url')}.sig`;

const request = (authorization?: string) =>
  new Request('https://runsheet.example.test/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });

const answer = async (authorization?: string) => {
  const response = await POST(request(authorization));
  return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
};

describe('laneOf', () => {
  it.each([
    ['Bearer aaa.bbb.ccc', 'relay'],
    ['bearer aaa.bbb.ccc', 'relay'],
    ['Bearer favor_runsheet_abc123', 'app'],
    ['bearer  favor_runsheet_abc123', 'app'],
    ['Bearer favor_runsheet_a.b.c', 'app'],
    ['Bearer aaa.bbb', null],
    ['Bearer aaa.bbb.ccc.ddd', null],
    ['Bearer aaa..ccc', null],
    ['Bearer opaque', null],
    ['Bearer other_favor_runsheet_abc', null],
    ['Basic aaa.bbb.ccc', null],
    ['', null],
  ])('puts %j in lane %j', (authorization, lane) => {
    expect(laneOf(request(authorization))).toBe(lane);
  });

  it('puts a request with no Authorization in no lane', () => {
    expect(laneOf(request())).toBeNull();
  });
});

describe('POST /mcp with an app key', () => {
  it('gets the answer an unusable bearer gets, and Rock is not asked', async () => {
    process.env.RUNSHEET_MCP_ENABLED = 'true';
    const unusable = await answer('Bearer opaque');
    expect(unusable.status).toBe(401);
    // Three dotted parts after the prefix would pass for a sign-in token further in.
    expect(await answer(`Bearer favor_runsheet_${LIVE_TOKEN}`)).toEqual(unusable);
    expect(rock).not.toHaveBeenCalled();
  });

  it('asks Rock about a sign-in token, as before', async () => {
    process.env.RUNSHEET_MCP_ENABLED = 'true';
    expect((await answer(`Bearer ${LIVE_TOKEN}`)).status).toBe(401);
    expect(rock).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, 'Bearer opaque', `Bearer ${LIVE_TOKEN}`, 'Bearer favor_runsheet_abc'])(
    'is 404 while /mcp is off, with %j',
    async (authorization) => {
      expect((await answer(authorization)).status).toBe(404);
      expect(rock).not.toHaveBeenCalled();
    },
  );
});
