import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { postgrestRequest } from './postgrestClient';

const config = { url: 'https://store.example.test', serviceRoleKey: 'test-key' } as Parameters<typeof postgrestRequest>[0];
const caller = (writes?: boolean) => ({ personId: 1, personIds: [1], writes }) as CallerSession;

describe('postgrestRequest for a caller', () => {
  beforeEach(() => {
    global.fetch = jest.fn(async () => new Response('', { status: 200 })) as any;
  });

  it.each(['POST', 'PATCH', 'DELETE'] as const)('refuses a %s in the read lane, and sends it in the write lane', async (method) => {
    const send = () => postgrestRequest(config, { method, path: 'things' });
    await expect(runAsCaller(caller(), send)).rejects.toThrow('Rock writes are not available on this path.');
    expect(global.fetch).not.toHaveBeenCalled();
    await runAsCaller(caller(true), send);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('reads in the read lane', async () => {
    await runAsCaller(caller(), () => postgrestRequest(config, { method: 'GET', path: 'things' }));
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
