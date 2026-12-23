import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { config as middlewareConfig } from '@/middleware';
import { GET, POST } from './route';

jest.mock('@/mcp/app', () => ({ handleMcp: jest.fn(async () => new Response('protocol')) }));

const get = (headers: Record<string, string>) => GET(new Request('https://runsheet.example.test/mcp', { headers }));
const BROWSER = { accept: 'text/html,application/xhtml+xml', 'sec-fetch-mode': 'navigate' };

beforeEach(() => {
  process.env.RUNSHEET_MCP_ENABLED = 'true';
});
afterEach(() => {
  delete process.env.RUNSHEET_MCP_ENABLED;
});

describe('/mcp', () => {
  it('gives a browser the page, with its own policy and nothing cached', async () => {
    const response = get(BROWSER);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('content-security-policy')).toMatch(/script-src 'nonce-/);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.text()).toContain('Runsheet');
  });

  it.each([{ accept: 'text/event-stream' }, { accept: 'application/json' }, {}, { ...BROWSER, authorization: 'Bearer x' }])(
    'never gives an assistant the page: %j',
    (headers) => {
      const response = get(headers as Record<string, string>);
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
    },
  );

  it('answers nothing at all while it is off', async () => {
    delete process.env.RUNSHEET_MCP_ENABLED;
    expect(get(BROWSER).status).toBe(404);
    expect((await POST(new Request('https://runsheet.example.test/mcp', { method: 'POST' }))).status).toBe(404);
  });

  it('is left alone by the middleware, which redirects; its neighbours are not', () => {
    const matches = (path: string) => new RegExp(`^${middlewareConfig.matcher[0]}$`).test(path);
    expect(matches('/mcp')).toBe(false);
    expect(matches('/mcp-notes')).toBe(true);
    expect(matches('/services/101')).toBe(true);
  });
});
