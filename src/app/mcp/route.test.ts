import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { handleMcp } from '@/mcp/app';
import { config as middlewareConfig } from '@/middleware';
import { GET, HEAD, POST } from './route';

jest.mock('@/mcp/app', () => ({ handleMcp: jest.fn(async () => new Response('protocol')) }));

beforeEach(() => {
  process.env.RUNSHEET_MCP_ENABLED = 'true';
});
afterEach(() => {
  delete process.env.RUNSHEET_MCP_ENABLED;
});

describe('/mcp', () => {
  it.each(['true', undefined])('has no page: GET and HEAD are refused with what is allowed (switch: %j)', (setting) => {
    if (!setting) delete process.env.RUNSHEET_MCP_ENABLED;
    for (const response of [GET(), HEAD()]) {
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
      expect(response.body).toBeNull();
    }
  });

  it('answers no message while it is off', async () => {
    delete process.env.RUNSHEET_MCP_ENABLED;
    expect((await POST(new Request('https://runsheet.example.test/mcp', { method: 'POST' }))).status).toBe(404);
  });

  it('hands on every request unchanged, except that an app pass is taken off first', async () => {
    const post = (authorization: string) =>
      new Request('https://runsheet.example.test/mcp', { method: 'POST', headers: { authorization } });
    const handled = jest.mocked(handleMcp);

    for (const authorization of ['Bearer aaa.bbb.ccc', 'Bearer opaque']) {
      const request = post(authorization);
      await POST(request);
      expect(handled.mock.lastCall?.[0]).toBe(request);
    }

    await POST(post('Bearer favor_runsheet_abc'));
    expect(handled.mock.lastCall?.[0].headers.get('authorization')).toBeNull();
  });

  it('is left alone by the middleware, which redirects; its neighbours are not', () => {
    const matches = (path: string) => new RegExp(`^${middlewareConfig.matcher[0]}$`).test(path);
    expect(matches('/mcp')).toBe(false);
    expect(matches('/mcp-notes')).toBe(true);
    expect(matches('/services/101')).toBe(true);
    expect(matches('/connect-ai/allow')).toBe(true);
  });
});
