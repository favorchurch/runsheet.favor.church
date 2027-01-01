import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as redisClient from '@/server-actions/internal/redisClient';

const getSession = jest.fn(async () => null);

jest.mock('next/headers', () => ({ headers: async () => new Headers() }));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: () => getSession() }));
// Redis is configured, so that anything that reaches for it gets as far as the command, which fails the test.
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  REDIS_URL: 'redis://127.0.0.1:1',
}));

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;
const ADDRESSES: [address: string, route: string][] = [
  ['/.well-known/oauth-protected-resource', '@/app/.well-known/oauth-protected-resource/route'],
  ['/.well-known/oauth-protected-resource/mcp', '@/app/.well-known/oauth-protected-resource/mcp/route'],
  ['/.well-known/oauth-authorization-server', '@/app/.well-known/oauth-authorization-server/route'],
  ['/api/mcp-auth/authorize', '@/app/api/mcp-auth/authorize/route'],
  ['/api/mcp-auth/token', '@/app/api/mcp-auth/token/route'],
  ['/api/mcp-auth/register', '@/app/api/mcp-auth/register/route'],
  ['/api/mcp-auth/revoke', '@/app/api/mcp-auth/revoke/route'],
  ['/api/mcp-auth/test-pass', '@/app/api/mcp-auth/test-pass/route'],
  ['/connect-ai/allow', '@/app/connect-ai/allow/route'],
  [`/connect-ai/confirm/${'a'.repeat(32)}`, '@/app/connect-ai/confirm/[id]/route'],
];

const originalEnv = { ...process.env };
const realFetch = globalThis.fetch;
const rock = jest.fn(async (): Promise<Response> => {
  throw new Error('fetch was called');
});

beforeEach(() => {
  globalThis.fetch = rock as unknown as typeof fetch;
});
afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

describe('while APP_MCP is shut', () => {
  it.each([undefined, 'off', 'onn'].flatMap((setting) => ADDRESSES.map(([at, file]) => ({ setting, at, file }))))(
    'every method of $at is an empty 404 with APP_MCP $setting, and nothing is looked at',
    async ({ setting, at, file }) => {
      if (setting !== undefined) process.env.APP_MCP = setting;
      process.env.APP_MCP_STEPS = '1';
      process.env.VERCEL_ENV = 'preview';
      process.env.ROCK_ENVIRONMENT = 'preview';
      process.env.AUTH0_BASE_URL = 'https://runsheet.example.test';
      process.env.CRON_SECRET = 'made-up-secret';
      const redis = jest.spyOn(redisClient, 'redisCommand').mockRejectedValue(new Error('Redis was called'));
      const readHeader = jest.fn(() => 'a=b');

      const route = jest.requireActual<Record<string, (request: Request) => Promise<Response>>>(file);
      for (const method of METHODS) {
        const request = new Request(`https://runsheet.example.test${at}`, { method });
        jest.spyOn(request.headers, 'get').mockImplementation(readHeader);
        const answer = await route[method](request);
        expect([at, method, answer.status, await answer.text()]).toEqual([at, method, 404, '']);
        expect(answer.headers.get('cache-control')).toBe('no-store');
      }
      expect(redis).not.toHaveBeenCalled();
      expect(rock).not.toHaveBeenCalled();
      expect(getSession).not.toHaveBeenCalled();
      expect(readHeader).not.toHaveBeenCalled();
    },
  );
});
