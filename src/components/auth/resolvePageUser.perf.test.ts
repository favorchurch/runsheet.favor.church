import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { resolvePageUser } from './resolvePageUser';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));

describe('resolvePageUser timing', () => {
  const original = process.env.RUNSHEET_PERF_LOG;
  let infoSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    jest.mocked(getRockSession).mockResolvedValue({
      personId: 101,
      contact: { id: 101, email: 'someone@example.com' },
      rolesMap: {},
      access: {},
    } as never);
  });

  afterEach(() => {
    infoSpy.mockRestore();
    if (original === undefined) delete process.env.RUNSHEET_PERF_LOG;
    else process.env.RUNSHEET_PERF_LOG = original;
  });

  it('times the page gate with label and duration only when RUNSHEET_PERF_LOG=1', async () => {
    process.env.RUNSHEET_PERF_LOG = '1';

    const user = await resolvePageUser({ email: 'someone@example.com' });

    expect(user.sub).toBe('101');
    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(String(infoSpy.mock.calls[0][0])).toMatch(/^\[perf\] page-gate \d+ms$/);
  });

  it('logs nothing when RUNSHEET_PERF_LOG is unset', async () => {
    delete process.env.RUNSHEET_PERF_LOG;

    await resolvePageUser({ email: 'someone@example.com' });

    expect(infoSpy).not.toHaveBeenCalled();
  });
});
