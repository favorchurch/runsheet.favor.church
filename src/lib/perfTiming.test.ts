import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { timed } from './perfTiming';

describe('timed', () => {
  let infoSpy: ReturnType<typeof jest.spyOn>;
  const original = process.env.RUNSHEET_PERF_LOG;

  beforeEach(() => {
    infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    infoSpy.mockRestore();
    if (original === undefined) delete process.env.RUNSHEET_PERF_LOG;
    else process.env.RUNSHEET_PERF_LOG = original;
  });

  it('is a no-op that returns the result when RUNSHEET_PERF_LOG is unset', async () => {
    delete process.env.RUNSHEET_PERF_LOG;
    await expect(timed('channel-list', async () => 42)).resolves.toBe(42);
    expect(infoSpy).not.toHaveBeenCalled();
  });

  it.each(['0', 'true', ''])('stays off for RUNSHEET_PERF_LOG=%p', async (value) => {
    process.env.RUNSHEET_PERF_LOG = value;
    await timed('channel-list', async () => 'x');
    expect(infoSpy).not.toHaveBeenCalled();
  });

  it('logs only the label and the duration when RUNSHEET_PERF_LOG=1', async () => {
    process.env.RUNSHEET_PERF_LOG = '1';
    const result = await timed('page-gate', async () => ({ email: 'someone@example.com', id: 12345 }));

    expect(result).toEqual({ email: 'someone@example.com', id: 12345 });
    expect(infoSpy).toHaveBeenCalledTimes(1);
    const args = infoSpy.mock.calls[0];
    expect(args).toHaveLength(1);
    expect(String(args[0])).toMatch(/^\[perf\] page-gate \d+ms$/);
  });

  it('logs the duration and rethrows when the work fails', async () => {
    process.env.RUNSHEET_PERF_LOG = '1';
    await expect(
      timed('channel-list', async () => {
        throw new Error('rock down for someone@example.com');
      }),
    ).rejects.toThrow('rock down');

    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(String(infoSpy.mock.calls[0][0])).toMatch(/^\[perf\] channel-list \d+ms$/);
  });
});
