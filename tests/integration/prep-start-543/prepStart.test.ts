import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { fakeRedis } from '@/server-actions/v3/plan/__fixtures__/fakeRedis';
import {
  configureStore,
  editorSession,
  fakeRock,
  MNL_CHANNEL,
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { rockDelete, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { readLiveWindow } from '@/server-actions/v3/internal/liveWindowSource';
import { planCacheTag } from '@/server-actions/v3/internal/planCache';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { fetchChannelChangeLog } from '@/server-actions/v3/internal/storeRepository';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { readPrepStart, savePrepStart, undoPrepStart } from '@/server-actions/v3/prep/prepStart';
import { groupVersions, planRestore } from '@/v3/history/model';

/* Issue 543, part D: the prep start, stored in the ForeignKey of the runsheet's channel. */

jest.mock('@/server-actions/internal/redisClient', () =>
  jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRedis').fakeRedisClient,
);
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/internal/rockFetch', () => {
  const { rockFetchMock } = jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock');
  return {
    ...rockFetchMock,
    rockPost: jest.fn(rockFetchMock.rockPost),
    rockPatch: jest.fn(),
    rockDelete: jest.fn(rockFetchMock.rockDelete),
  };
});

const patch = jest.mocked(rockPatch);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const PATH = `/ContentChannels/${MNL_CHANNEL}`;
const LOCK = `runsheet:v3:field:${MNL_CHANNEL}:0:prep-start`;

const channel = (id = MNL_CHANNEL) => fakeRock.channels.get(id) as { Name: string; ForeignKey?: string | null };
/** The fake keeps item patches only, so the channel's are applied here. */
async function applyPatch(url: string, body: unknown) {
  fakeRedis.log.push(`patch ${url}`);
  await fakeRock.patch(url, body);
  const id = /^\/ContentChannels\/(\d+)$/.exec(url)?.[1];
  if (id) Object.assign(channel(Number(id)), body);
}
const write = (value: string | null) => ({ method: 'PATCH', url: PATH, body: { ForeignKey: value } });
const save = (start: string, baseValue: string | null = null, channelId = MNL_CHANNEL) => savePrepStart({ channelId, baseValue, start });
/** Every Rock write by any verb, the fake's own list being fed by all of them. */
const rockWrites = () => fakeRock.writes;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  fakeRedis.reset();
  seedRunsheets(); // MNL Service // August 16, 2026 // 10AM, nothing stored
  unconfigureStore();
  patch.mockImplementation(applyPatch as never);
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  jest.useRealTimers();
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

describe('who may', () => {
  const calls = {
    read: () => readPrepStart(MNL_CHANNEL),
    save: () => save('07:30'),
    undo: () => undoPrepStart({ channelId: MNL_CHANNEL, baseValue: null, restore: '7:30:00 AM' }),
  };

  it.each(Object.entries(calls))('refuses a viewer to %s', async (_name, call) => {
    jest.mocked(getRockSession).mockResolvedValue(viewerSession());
    await expect(call()).resolves.toEqual({
      status: 'failed',
      reason: 'unauthorized',
      error: 'Unauthorized: Only runsheet editors can perform this action.',
    });
    expect(rockWrites()).toEqual([]);
  });

  it.each([calls.save, calls.undo])('refuses a caller who may not write before anything is read or locked', async (call) => {
    const caller = { ...editorSession('MNL'), personId: 1, personIds: [1] } as unknown as CallerSession;
    await expect(runAsCaller(caller, call)).resolves.toEqual({
      status: 'failed',
      reason: 'unauthorized',
      error: 'Rock writes are not available on this path.',
    });
    expect(fakeRock.reads).toEqual([]);
    expect(fakeRedis.log).toEqual([]);
    expect(getRockSession).not.toHaveBeenCalled();
  });

  it('gives an editor what the sheet opens with', async () => {
    await expect(readPrepStart(MNL_CHANNEL)).resolves.toEqual({
      status: 'ready', stored: null, startMinutes: 9 * 60, eventMinutes: 10 * 60, global: false,
    });
  });
});

describe('the write', () => {
  it('patches the ForeignKey of the channel and nothing else, under the field lock', async () => {
    const name = channel().Name;
    await expect(save('07:30')).resolves.toEqual({
      status: 'saved',
      stored: '7:30:00 AM',
      startMinutes: 450,
      previous: null,
      history: { recorded: false, reason: 'unconfigured' },
    });
    expect(rockWrites()).toEqual([write('7:30:00 AM')]);
    expect(rockPost).not.toHaveBeenCalled();
    expect(rockDelete).not.toHaveBeenCalled();
    expect(channel().Name).toBe(name);
    expect(fakeRedis.log).toEqual([`lock ${LOCK}`, `patch ${PATH}`, `unlock ${LOCK}`]);
  });

  it('writes nothing while another change holds the lock', async () => {
    jest.useFakeTimers();
    fakeRedis.hold(LOCK);
    const result = save('07:30');
    await jest.advanceTimersByTimeAsync(6_000);
    await expect(result).resolves.toEqual({ status: 'failed', reason: 'rock-error', error: 'Someone else is changing this. Try again.' });
    expect(rockWrites()).toEqual([]);
  });

  it('returns both values on a clash, names who made theirs, and writes nothing', async () => {
    configureStore();
    await save('08:00');
    fakeRock.writes = [];
    await expect(save('07:00')).resolves.toEqual({
      status: 'conflict',
      mine: { stored: '7:00:00 AM', startMinutes: 420 },
      theirs: { stored: '8:00:00 AM', startMinutes: 480 },
      by: { personId: 505, displayName: 'Ada Editor', changedAt: '2026-08-16T01:00:00.000Z' },
    });
    expect(rockWrites()).toEqual([]);
  });

  it('answers a repeated save as saved without writing again', async () => {
    await save('07:30');
    fakeRock.writes = [];
    await expect(save('07:30')).resolves.toMatchObject({ status: 'saved', stored: '7:30:00 AM', previous: null });
    expect(rockWrites()).toEqual([]);
  });

  it('writes nothing when the start would not move, so nothing stored stays nothing stored', async () => {
    await expect(save('09:00')).resolves.toMatchObject({ status: 'saved', stored: null, startMinutes: 540 });
    expect(rockWrites()).toEqual([]);
  });

  it('reads back, and reports another value Rock holds after the write as a clash', async () => {
    patch.mockImplementationOnce((async (url: string, body: unknown) => {
      await applyPatch(url, body);
      channel().ForeignKey = '6:00:00 AM';
    }) as never);
    await expect(save('07:30')).resolves.toMatchObject({ status: 'conflict', theirs: { stored: '6:00:00 AM' }, by: null });
  });

  it('says it could not save when Rock refused the write', async () => {
    patch.mockRejectedValueOnce(new Error('Rock API error: 500') as never);
    await expect(save('07:30')).resolves.toEqual({ status: 'failed', reason: 'rock-error', error: 'Could not save the prep start.' });
    expect(channel().ForeignKey).toBeUndefined();
  });

  it('counts a write that landed although the answer was an error', async () => {
    patch.mockImplementationOnce((async (url: string, body: unknown) => {
      await applyPatch(url, body);
      throw new Error('socket hang up');
    }) as never);
    await expect(save('07:30')).resolves.toMatchObject({ status: 'saved', stored: '7:30:00 AM' });
  });
});

describe('what may be stored', () => {
  const LATE = 'Prep starts before the service, 10:00 AM, or together with it.';
  const NOT_A_CLOCK = 'Enter a time for the prep start.';

  it.each([
    ['10:01', LATE],
    ['13:00', LATE],
    ['21:59', LATE],
    ['', NOT_A_CLOCK],
    ['24:00', NOT_A_CLOCK],
    ['9:00', NOT_A_CLOCK],
    ['09:60', NOT_A_CLOCK],
    ['nine', NOT_A_CLOCK],
  ])('refuses %p', async (start, error) => {
    await expect(save(start)).resolves.toEqual({ status: 'failed', reason: 'rejected', error });
    expect(rockWrites()).toEqual([]);
  });

  it.each([
    ['together with the service', '10:00', '10:00:00 AM'],
    ['12 hours before it, the evening before', '22:00', '10:00:00 PM'],
  ])('takes a start %s', async (_name, start, stored) => {
    await expect(save(start)).resolves.toMatchObject({ status: 'saved', stored });
  });

  it('takes 12 hours before an evening event and refuses any more, which only the classic editor stores', async () => {
    channel().Name = 'MNL Service // August 16, 2026 // 8PM';
    await expect(save('07:59')).resolves.toEqual({
      status: 'failed', reason: 'rejected', error: 'Prep starts before the service, 8:00 PM, or together with it.',
    });
    expect(rockWrites()).toEqual([]);
    await expect(save('08:00')).resolves.toMatchObject({ status: 'saved', stored: '8:00:00 AM' });
  });

  it('takes the evening before an event just after midnight', async () => {
    channel().Name = 'MNL Service // August 16, 2026 // 12:30AM';
    await expect(save('23:00')).resolves.toMatchObject({ status: 'saved', stored: '11:00:00 PM' });
  });

  it('stores a Global runsheet as sent, in Manila time, whichever campus the editor is of', async () => {
    channel().Name = 'Global Prayer Night // December 31, 2026 // 8PM';
    jest.mocked(getRockSession).mockResolvedValue(editorSession('BNE'));
    const store = configureStore();
    await expect(save('18:30')).resolves.toMatchObject({ status: 'saved', stored: '6:30:00 PM' });
    expect(store.appended[0].p_entries[0].summary).toBe('Prep start moved from 7:00 PM to 6:30 PM MNL');
    await expect(readPrepStart(MNL_CHANNEL)).resolves.toMatchObject({ global: true, eventMinutes: 20 * 60 });
  });
});

describe('undo', () => {
  const undo = (baseValue: string | null, restore: string | null) => undoPrepStart({ channelId: MNL_CHANNEL, baseValue, restore });

  it('puts back "nothing stored"', async () => {
    await save('07:30');
    fakeRock.writes = [];
    await expect(undo('7:30:00 AM', null)).resolves.toMatchObject({ status: 'saved', stored: null, startMinutes: 540 });
    expect(rockWrites()).toEqual([write(null)]);
    expect(channel().ForeignKey).toBeNull();
  });

  it('puts back the exact text Rock held', async () => {
    channel().ForeignKey = '08:15 am';
    const saved = await save('07:30', '08:15 am');
    expect(saved).toMatchObject({ previous: '08:15 am' });
    await undo('7:30:00 AM', '08:15 am');
    expect(channel().ForeignKey).toBe('08:15 am');
  });

  it('writes the default back to nothing stored although the start does not move', async () => {
    channel().ForeignKey = '9:00:00 AM';
    await undo('9:00:00 AM', null);
    expect(rockWrites()).toEqual([write(null)]);
  });

  it('puts back a start after the event only when the log says it was just replaced', async () => {
    configureStore();
    channel().ForeignKey = '11:00:00 AM';
    await expect(undo('11:00:00 AM', '1:00:00 PM')).resolves.toEqual({
      status: 'failed', reason: 'rejected', error: 'That prep start cannot be put back.',
    });
    await save('07:30', '11:00:00 AM');
    await expect(undo('7:30:00 AM', '1:00:00 PM')).resolves.toMatchObject({ status: 'failed', reason: 'rejected' });
    await expect(undo('7:30:00 AM', '11:00:00 AM')).resolves.toMatchObject({ status: 'saved', stored: '11:00:00 AM' });
  });

  it('refuses text that is not a clock', async () => {
    await expect(undo(null, 'see notes')).resolves.toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(rockWrites()).toEqual([]);
  });

  it('does not take back a change someone else has since replaced', async () => {
    await save('07:30');
    channel().ForeignKey = '6:00:00 AM';
    fakeRock.writes = [];
    await expect(undo('7:30:00 AM', null)).resolves.toMatchObject({ status: 'conflict', theirs: { stored: '6:00:00 AM' } });
    expect(rockWrites()).toEqual([]);
  });
});

describe('version history', () => {
  const log = () => fetchChannelChangeLog(getV3StoreConfig()!, MNL_CHANNEL, { limit: 50 });

  it('gets one entry per change, in plain words', async () => {
    const store = configureStore();
    await expect(save('07:30')).resolves.toMatchObject({ history: { recorded: true, revision: 1 } });
    expect(store.appended).toHaveLength(1);
    await expect(log()).resolves.toEqual([
      expect.objectContaining({
        itemId: null,
        fieldKey: 'prep-start',
        beforeValue: null,
        afterValue: '7:30:00 AM',
        summary: 'Prep start moved from 9:00 AM to 7:30 AM',
      }),
    ]);
    expect(groupVersions(await log()).map((version) => version.summary)).toEqual(['Prep start moved from 9:00 AM to 7:30 AM.']);
  });

  it('restores an older version with that entry present', async () => {
    configureStore();
    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'DURATION', baseValue: '5', value: '8' });
    await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'DURATION', baseValue: '20', value: '25' });
    await save('07:30');
    const plan = await getServicePlan(MNL_CHANNEL);
    if (!plan.success) throw new Error(plan.error);

    const restore = planRestore(await log(), 1, plan.plan);
    expect(restore).toMatchObject({ skipped: 0, prepKept: true });
    expect(restore.writes).toEqual([expect.objectContaining({ itemId: 2, field: 'DURATION', value: '20' })]);
    await expect(saveField(restore.writes[0])).resolves.toMatchObject({ status: 'saved', value: '20' });
    expect(channel().ForeignKey).toBe('7:30:00 AM');
  });
});

describe('the next read', () => {
  const access = () => ({ allowed: true, channelName: channel().Name }) as never;
  const planStart = async () => {
    const result = await getServicePlan(MNL_CHANNEL);
    return result.success ? result.plan.serviceStartMinutes : result.error;
  };

  it('shows the new start in the plan, the live window and the lists', async () => {
    await expect(planStart()).resolves.toBe(540);
    await expect(readLiveWindow(MNL_CHANNEL, 'MNL', access())).resolves.toEqual({ start: 540, end: 600 });

    await save('07:30');

    expect(fakeDataCache.invalidatedTags).toContain(planCacheTag(MNL_CHANNEL));
    // The layout holds every screen that lists services.
    expect(fakeDataCache.invalidatedPaths).toContain('/');
    await expect(planStart()).resolves.toBe(450);
    await expect(readLiveWindow(MNL_CHANNEL, 'MNL', access())).resolves.toEqual({ start: 450, end: 510 });
  });
});
