import { LIVE_EDIT_SERVICES } from '../liveServices';
import type { AwayChange } from '../editTypes';

jest.mock('@/server-actions/v3/roster/leader/write/leaderWriteActions', () => ({}));

const CHANGES = [
  { action: 'remove', request: { clientRequestId: 'a', groupId: 1, attendanceId: 11 } },
  { action: 'remove', request: { clientRequestId: 'b', groupId: 1, attendanceId: 12 } },
] as AwayChange[];

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

it('gives each change its own answer when the request is taken', async () => {
  const results = [{ ok: true }, { ok: false, kind: 'write-failed', error: 'No.' }];
  global.fetch = jest.fn(async () => ({ json: async () => ({ ok: true, results }) })) as never;
  await expect(LIVE_EDIT_SERVICES.sendAway!(CHANGES)).resolves.toEqual(results);
});

it('gives a refusal of the whole send request to each change as its answer', async () => {
  const refusal = { ok: false, kind: 'forbidden', error: 'This request came from another origin.' };
  global.fetch = jest.fn(async () => ({ json: async () => refusal })) as never;
  await expect(LIVE_EDIT_SERVICES.sendAway!(CHANGES)).resolves.toEqual([refusal, refusal]);
});
