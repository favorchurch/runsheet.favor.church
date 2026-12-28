import { describe, expect, it } from '@jest/globals';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import { callerRefusal } from './callerRefusal';

const write = { method: 'POST' as const, path: '/ContentChannelItems' };
const caller = { personId: 1, personIds: [1] } as never;

describe('callerRefusal', () => {
  it('passes the website, which has no caller', () => {
    expect(callerRefusal(write)).toBeNull();
  });

  it('refuses a caller whose run may not write, with the refusal message', async () => {
    await runAsCaller(caller, async () => {
      expect(callerRefusal(write)).toBe('Rock writes are not available on this path.');
    });
  });

  it('passes a caller whose run may write', async () => {
    await runAsCaller(caller, async () => {
      expect(callerRefusal(write)).toBeNull();
    }, { writes: true });
  });
});
