import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import {
  configureStore,
  editorSession,
  fakeRock,
  isItemRead,
  MNL_CHANNEL,
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from './__fixtures__/fakeRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(), redisCommand: jest.fn() }));

import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('./__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  jest.mocked(isRedisEnabled).mockReturnValue(false);
  seedRunsheets();
  unconfigureStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

import { saveField } from './saveField';
import type { SaveFieldOptions, SaveTrace } from './operations';
import { applyOfflineBatch } from './applyOfflineBatch';

describe('saveField authorization', () => {
  it('gives a viewer an authorization error and writes nothing', async () => {
    mockSession.mockResolvedValue(viewerSession());

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>New</p>' });

    expect(result).toEqual({
      status: 'failed',
      reason: 'unauthorized',
      error: 'Unauthorized: Only runsheet editors can perform this action.',
    });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
  });

  it('denies an editor from another campus without revealing the runsheet or writing', async () => {
    mockSession.mockResolvedValue(editorSession('BNE'));

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>x</p>' });

    expect(result.status).toBe('failed');
    expect(result).toMatchObject({ reason: 'not-found' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('refuses an item from another runsheet without reading back or writing its value', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 50, field: 'AUDIO', baseValue: '', value: '<p>x</p>' });

    expect(result).toEqual({ status: 'failed', reason: 'invalid', error: 'One or more runsheet items are not part of this runsheet.' });
    expect(JSON.stringify(result)).not.toContain('BNE secret');
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(50, 'AUDIO')).toBe('<p>BNE secret</p>');
  });

  it('reports a deleted item as not found and does not recreate it', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 999, field: 'AUDIO', baseValue: '', value: '<p>x</p>' });

    expect(result).toMatchObject({ status: 'failed', reason: 'not-found' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([
    ['an unknown field', 'NOT_A_FIELD'],
    ['the hidden sibling key', 'SIBLINGKEY'],
    ['preacher notes', 'PreacherNotes'],
  ])('refuses %s', async (_label, field) => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field, baseValue: '', value: 'x' });
    expect(result).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });
});

describe('saving a field as a caller who may not write', () => {
  const REFUSAL = { status: 'failed', reason: 'unauthorized', error: 'Rock writes are not available on this path.' };
  const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>New</p>' };
  const asRefused = async <T>(work: () => Promise<T>) => {
    const { runAsCaller } = await import('@/auth0-hooks/server/callerSession');
    return runAsCaller({ ...editorSession('MNL'), personId: 1, personIds: [1] } as never, work);
  };
  beforeEach(() => {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
  });

  it('asks for no lock and writes nothing', async () => {
    await expect(asRefused(() => saveField(input))).resolves.toEqual(REFUSAL);

    expect(redisCommand).not.toHaveBeenCalled();
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('is not answered as saved when Rock already holds the same value', async () => {
    await expect(asRefused(() => saveField({ ...input, baseValue: '<p>Old</p>', value: '<p>Mics on</p>' }))).resolves.toEqual(REFUSAL);
  });

  it('answers each replayed offline edit with the refusal', async () => {
    const result = await asRefused(() =>
      applyOfflineBatch({
        channelId: MNL_CHANNEL,
        ops: [{ opId: 'op-1', kind: 'saveField', itemId: 1, field: 'AUDIO', baseValue: input.baseValue, value: input.value }],
      }),
    );

    expect(result).toEqual({ success: false, error: REFUSAL.error, results: [{ opId: 'op-1', result: REFUSAL }] });
    expect(redisCommand).not.toHaveBeenCalled();
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('refuses both ways a copy writes, without marking a request as sent', async () => {
    const { appendCopiedActivity, gateEdit, runSaveField } = await import('./operations');
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error('gate refused');
    const trace: SaveTrace = {};
    const checkLease = jest.fn(async () => {});

    await expect(asRefused(() => runSaveField(gate.ctx, input, undefined, trace))).resolves.toEqual(REFUSAL);
    await expect(
      asRefused(() =>
        appendCopiedActivity(gate.ctx, [{ key: 'ACTIVITYTITLE', kind: 'title', raw: '<p>Welcome</p>' }], { title: 'welcome' } as never, checkLease),
      ),
    ).resolves.toEqual(REFUSAL);

    expect(trace).toEqual({});
    expect(redisCommand).not.toHaveBeenCalled();
    expect(fakeRock.dataWrites()).toEqual([]);
  });
});

describe('saveField concurrency', () => {
  it('does not report a partial title write as saved when the rich title PATCH fails', async () => {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      if (url.startsWith('/AttributeValues/')) throw new Error('attribute write failed');
      await originalPatch(url, body);
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'title', baseValue: '<p>Welcome</p>', value: '<p><strong>Welcome</strong></p>' });
      expect(result).toMatchObject({ status: 'failed', reason: 'rock-error' });
      expect(fakeRock.value(1, 'ACTIVITYTITLE')).toBe('<p>Welcome</p>');
      expect(fakeRock.dataWrites()).toHaveLength(1);
    } finally { fakeRock.patch = originalPatch; }
  });
  it('records the confirmed title PATCH and stops when the lease is lost before the attribute write', async () => {
    const store = configureStore();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let holder = '';
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') { holder = String(cmd[2]); return 'OK' as never; }
      if (holder !== cmd[4]) return 0 as never;
      if (!String(cmd[1]).includes('pexpire')) holder = '';
      return 1 as never;
    });
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url === '/ContentChannelItems/1') holder = '';
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'title', baseValue: '<p>Welcome</p>', value: '<p>New title</p>' });
      expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Welcome</p>' });
      expect(fakeRock.dataWrites()).toEqual([{ method: 'PATCH', url: '/ContentChannelItems/1', body: { Title: 'New title' } }]);
      expect(store.appended[0].p_entries).toEqual([expect.objectContaining({ before_value: '<p>Welcome</p>', after_value: 'New title' })]);
    } finally { fakeRock.patch = originalPatch; }
  });
  it.each([false, true])('records a confirmed write after lease loss with competing read-back: %s', async (competing) => {
    const store = configureStore();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let holder = '';
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') { holder = String(cmd[2]); return 'OK' as never; }
      if (holder !== cmd[4]) return 0 as never;
      if (!String(cmd[1]).includes('pexpire')) holder = '';
      return 1 as never;
    });
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) {
        holder = '';
        if (competing) fakeRock.setValue(1, 'AUDIO', '<p>Other</p>');
      }
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
      expect(result).toMatchObject(competing
        ? { status: 'conflict', theirs: '<p>Other</p>' }
        : { status: 'saved', value: '<p>Mine</p>', history: { recorded: true } });
      expect(fakeRock.dataWrites()).toHaveLength(1);
      expect(store.appended[0].p_entries).toEqual([expect.objectContaining({ before_value: '<p>Mics on</p>', after_value: '<p>Mine</p>' })]);
    } finally { fakeRock.patch = originalPatch; }
  });
  it('serializes an offline batch edit against an online edit', async () => {
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const writing = new Promise<void>((resolve) => { entered = resolve; });
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      if (url.startsWith('/AttributeValues/')) { entered(); await waiting; }
      await originalPatch(url, body);
    };
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>' };
      const online = saveField({ ...input, value: '<p>Online</p>' });
      await writing;
      const batch = applyOfflineBatch({ channelId: MNL_CHANNEL, ops: [{ opId: 'one', kind: 'saveField', itemId: 1, field: 'AUDIO', baseValue: input.baseValue, value: '<p>Offline</p>' }] });
      await new Promise((resolve) => setTimeout(resolve, 60));
      unblock();
      expect(await online).toMatchObject({ status: 'saved' });
      expect((await batch).results[0].result).toMatchObject({ status: 'conflict', theirs: '<p>Online</p>' });
      expect(fakeRock.dataWrites()).toHaveLength(1);
    } finally { unblock(); fakeRock.patch = originalPatch; }
  });

  it.each([false, true])('stops after lease loss and handles a failed conflict read: %s', async (readFails) => {
    jest.useFakeTimers();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let holder = '';
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') {
        if (holder) return null;
        holder = String(cmd[2]);
        return 'OK' as never;
      }
      if (holder !== cmd[4]) return 0 as never;
      if (!String(cmd[1]).includes('pexpire')) holder = '';
      return 1 as never;
    });
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const reading = new Promise<void>((resolve) => { entered = resolve; });
    const originalGet = fakeRock.get;
    let paused = false;
    let failRead = false;
    fakeRock.get = async (url, params) => {
      if (!paused && url === '/AttributeValues') { paused = true; entered(); await waiting; }
      if (failRead && isItemRead(url, params, 1)) throw new Error('read unavailable');
      return originalGet(url, params);
    };
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>' };
      const first = saveField({ ...input, value: '<p>First</p>' });
      await reading;
      holder = '';
      await jest.advanceTimersByTimeAsync(20000);
      expect(await saveField({ ...input, value: '<p>Second</p>' })).toMatchObject({ status: 'saved' });
      failRead = readFails;
      unblock();
      expect(await first).toMatchObject(readFails
        ? { status: 'failed', reason: 'rock-error', error: expect.stringMatching(/try again/i) }
        : { status: 'conflict', theirs: '<p>Second</p>' });
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Second</p>');
      expect(fakeRock.dataWrites()).toHaveLength(1);
    } finally { unblock(); fakeRock.get = originalGet; jest.useRealTimers(); }
  });
  it('makes one Rock read after a failed renewal to name their value, then writes nothing more', async () => {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let holder = '';
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') {
        if (holder) return null;
        holder = String(cmd[2]);
        return 'OK' as never;
      }
      if (holder !== cmd[4]) return 0 as never;
      if (!String(cmd[1]).includes('pexpire')) holder = '';
      return 1 as never;
    });
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const reading = new Promise<void>((resolve) => { entered = resolve; });
    const originalGet = fakeRock.get;
    let paused = false;
    let counting = false;
    const readsAfterLoss: string[] = [];
    fakeRock.get = async (url, params) => {
      if (counting) readsAfterLoss.push(url);
      if (!paused && url === '/AttributeValues') { paused = true; entered(); await waiting; }
      return originalGet(url, params);
    };
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>' };
      const first = saveField({ ...input, value: '<p>First</p>' });
      await reading;
      holder = '';
      expect(await saveField({ ...input, value: '<p>Second</p>' })).toMatchObject({ status: 'saved' });
      const writesBeforeLoss = fakeRock.dataWrites().length;
      counting = true;
      unblock();
      expect(await first).toMatchObject({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs: '<p>Second</p>' });
      expect(readsAfterLoss).toEqual(['/ContentChannelItems']);
      expect(fakeRock.dataWrites()).toHaveLength(writesBeforeLoss);
      expect(writesBeforeLoss).toBe(1);
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Second</p>');
    } finally { unblock(); fakeRock.get = originalGet; }
  });

  it('stops before any Rock read or write when the lease is lost before the field is resolved', async () => {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let holder = '';
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') { holder = String(cmd[2]); return 'OK' as never; }
      if (holder !== cmd[4]) return 0 as never;
      if (!String(cmd[1]).includes('pexpire')) holder = '';
      return 1 as never;
    });
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const reading = new Promise<void>((resolve) => { entered = resolve; });
    const originalGet = fakeRock.get;
    let paused = false;
    let counting = false;
    const readsAfterLoss: string[] = [];
    fakeRock.get = async (url, params) => {
      if (counting) readsAfterLoss.push(url);
      if (!paused && isItemRead(url, params, 1)) { paused = true; entered(); await waiting; }
      return originalGet(url, params);
    };
    try {
      const pending = saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
      await reading;
      holder = '';
      counting = true;
      unblock();
      expect(await pending).toMatchObject({ status: 'failed', reason: 'rock-error', error: expect.stringMatching(/try again/i) });
      expect(readsAfterLoss).toEqual([]);
      expect(fakeRock.dataWrites()).toEqual([]);
    } finally { unblock(); fakeRock.get = originalGet; }
  });

  it.each([false, true])('serializes concurrent saves with Redis enabled: %s', async (redis) => {
    jest.mocked(isRedisEnabled).mockReturnValue(redis);
    const held = new Map<string, string>();
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      const key = String(cmd[0] === 'SET' ? cmd[1] : cmd[3]);
      if (cmd[0] === 'SET') {
        if (held.has(key)) return null;
        held.set(key, String(cmd[2]));
        return 'OK' as never;
      }
      if (held.get(key) !== cmd[4]) return 0 as never;
      if (!String(cmd[1]).includes('pexpire')) held.delete(key);
      return 1 as never;
    });
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const writing = new Promise<void>((resolve) => { entered = resolve; });
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      if (url.startsWith('/AttributeValues/')) { entered(); await waiting; }
      await originalPatch(url, body);
    };
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>' };
      const first = saveField({ ...input, value: '<p>First</p>' });
      await writing;
      const second = saveField({ ...input, value: '<p>Second</p>' });
      await new Promise((resolve) => setTimeout(resolve, 60));
      unblock();
      expect(await first).toMatchObject({ status: 'saved', value: '<p>First</p>' });
      expect(await second).toMatchObject({ status: 'conflict', theirs: '<p>First</p>' });
      expect(fakeRock.dataWrites()).toHaveLength(1);
      if (redis) expect(jest.mocked(redisCommand)).toHaveBeenCalledWith(expect.arrayContaining(['NX', 'EX']), { undo: expect.arrayContaining(['EVAL']) });
    } finally { unblock(); fakeRock.patch = originalPatch; }
  });

  it('keeps a long-running save locked past the original lease', async () => {
    jest.useFakeTimers();
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const writing = new Promise<void>((resolve) => { entered = resolve; });
    const originalPatch = fakeRock.patch;
    let first = true;
    fakeRock.patch = async (url, body) => {
      if (first && url.startsWith('/AttributeValues/')) { first = false; entered(); await waiting; }
      await originalPatch(url, body);
    };
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>First</p>' };
      const saving = saveField(input);
      await writing;
      await jest.advanceTimersByTimeAsync(61000);
      const second = saveField({ ...input, value: '<p>Second</p>' });
      await jest.advanceTimersByTimeAsync(2100);
      expect(await second).toMatchObject({ status: 'failed', reason: 'rock-error' });
      expect(fakeRock.dataWrites()).toEqual([]);
      unblock();
      expect(await saving).toMatchObject({ status: 'saved' });
      expect(fakeRock.dataWrites()).toHaveLength(1);
    } finally { unblock(); fakeRock.patch = originalPatch; jest.useRealTimers(); }
  });

  it('releases the lock after a Rock write timeout without issuing another write', async () => {
    const originalPatch = fakeRock.patch;
    let attempts = 0;
    fakeRock.patch = async (url, body) => {
      if (url.startsWith('/AttributeValues/')) { attempts++; throw new Error('timeout'); }
      await originalPatch(url, body);
    };
    const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>First</p>' };
    try {
      expect(await saveField(input)).toMatchObject({ status: 'failed', reason: 'rock-error' });
      expect(attempts).toBe(1);
      expect(fakeRock.dataWrites()).toEqual([]);
    } finally { fakeRock.patch = originalPatch; }
    expect(await saveField(input)).toMatchObject({ status: 'saved' });
    expect(fakeRock.dataWrites()).toHaveLength(1);
  });

  it('allows another field to save while a field is locked', async () => {
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const writing = new Promise<void>((resolve) => { entered = resolve; });
    const originalPatch = fakeRock.patch;
    let firstPatch = true;
    fakeRock.patch = async (url, body) => {
      if (firstPatch && url.startsWith('/AttributeValues/')) { firstPatch = false; entered(); await waiting; }
      await originalPatch(url, body);
    };
    try {
      const first = saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>First</p>' });
      await writing;
      const second = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'title', baseValue: '<p>Welcome</p>', value: '<p>New title</p>' });
      expect(second.status).toBe('saved');
      unblock();
      expect((await first).status).toBe('saved');
    } finally { unblock(); fakeRock.patch = originalPatch; }
  });

  it('times out a delayed Redis claim and releases a late successful lease without writing', async () => {
    jest.useFakeTimers();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let finish!: (value: string) => void;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    jest.mocked(redisCommand).mockImplementation(async (cmd) => cmd[0] === 'SET' ? await pending as never : 1 as never);
    try {
      const save = saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>First</p>' });
      await jest.advanceTimersByTimeAsync(2100);
      expect(await save).toMatchObject({ status: 'failed', reason: 'rock-error', error: expect.stringMatching(/try again/i) });
      expect(fakeRock.dataWrites()).toEqual([]);
      const set = jest.mocked(redisCommand).mock.calls.find(([cmd]) => cmd[0] === 'SET')![0];
      finish('OK');
      await jest.advanceTimersByTimeAsync(0);
      expect(jest.mocked(redisCommand)).toHaveBeenCalledWith(['EVAL', expect.stringContaining("redis.call('get', KEYS[1]) == ARGV[1]"), 1, set[1], set[2]], { mustArrive: true });
      expect(fakeRock.dataWrites()).toEqual([]);
    } finally { jest.useRealTimers(); }
  });

  it('keeps a successful save result when Redis release fails', async () => {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') return 'OK' as never;
      if (String(cmd[1]).includes('pexpire')) return 1 as never;
      throw new Error('release failed');
    });
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>New</p>' });
    expect(result).toMatchObject({ status: 'saved', value: '<p>New</p>' });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>New</p>');
  });

  it('returns a try-again error without writing when the lock is unavailable', async () => {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockResolvedValue(null);
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>First</p>' });
    expect(result).toMatchObject({ status: 'failed', reason: 'rock-error', error: expect.stringMatching(/try again/i) });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('writes when the base value matches Rock and returns the Rock read-back', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mics <strong>off</strong></p>' });

    expect(result).toEqual({
      status: 'saved',
      itemId: 1,
      field: 'AUDIO',
      value: '<p>Mics <strong>off</strong></p>',
      history: { recorded: false, reason: 'unconfigured' },
    });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics <strong>off</strong></p>');
    // Only the one field was written.
    expect(fakeRock.dataWrites()).toEqual([
      { method: 'PATCH', url: expect.stringMatching(/^\/AttributeValues\/\d+$/), body: { Value: '<p>Mics <strong>off</strong></p>' } },
    ]);
  });

  it('accepts a re-encoded read-back after writing', async () => {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', '<p><span style="color:#ff0000;">typed</span></p>');
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: red">typed</span></p>' });
      expect(result).toMatchObject({ status: 'saved', value: '<p><span style="color:#ff0000;">typed</span></p>' });
      expect(fakeRock.dataWrites()).toHaveLength(1);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('attributes a read-back conflict only when the latest entry matches Rock', async () => {
    configureStore({ changeLog: [{
      id: 9, channel_id: MNL_CHANNEL, revision: 4, entry_index: 0, actor_person_id: 777, actor_display_name: 'Bea Other',
      changed_at: '2026-08-16T00:59:00.000Z', item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Theirs</p>', summary: 'x',
    }] });
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', '<p>Theirs</p>');
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
      expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Theirs</p>', by: { personId: 777, displayName: 'Bea Other' } });
    } finally { fakeRock.patch = originalPatch; }
  });

  it('returns a conflict with their value and last editor, and does not write, when Rock changed', async () => {
    configureStore({
      changeLog: [
        {
          id: 9, channel_id: MNL_CHANNEL, revision: 4, entry_index: 0, actor_person_id: 777, actor_display_name: 'Bea Other',
          changed_at: '2026-08-16T00:59:00.000Z', item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Theirs</p>', summary: 'x',
        },
      ],
    });
    fakeRock.setValue(1, 'AUDIO', '<p>Theirs</p>');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

    expect(result).toEqual({
      status: 'conflict',
      itemId: 1,
      field: 'AUDIO',
      theirs: '<p>Theirs</p>',
      by: { personId: 777, displayName: 'Bea Other', changedAt: '2026-08-16T00:59:00.000Z' },
    });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Theirs</p>');
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('does not name a V3 editor whose change is no longer what Rock holds', async () => {
    configureStore({
      changeLog: [
        {
          id: 9, channel_id: MNL_CHANNEL, revision: 4, entry_index: 0, actor_person_id: 777, actor_display_name: 'Bea Other',
          changed_at: '2026-08-16T00:59:00.000Z', item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Bea wrote this</p>', summary: 'x',
        },
      ],
    });
    // Changed since by someone outside V3 (the classic editor writes no change log).
    fakeRock.setValue(1, 'AUDIO', '<p>Classic editor text</p>');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

    expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Classic editor text</p>', by: null });
  });

  it('returns a conflict with an unknown editor when the store is not configured', async () => {
    fakeRock.setValue(1, 'AUDIO', '<p>Theirs</p>');
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
    expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Theirs</p>', by: null });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('treats a stale empty base as a conflict when someone has since filled the field', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 3, field: 'AUDIO', baseValue: '<p>old</p>', value: '<p>Mine</p>' });
    expect(result).toMatchObject({ status: 'conflict', theirs: '' });
  });

  it('accepts a null base for a field that is still empty', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 3, field: 'AUDIO', baseValue: null, value: '<p>Fresh</p>' });
    expect(result).toMatchObject({ status: 'saved', value: '<p>Fresh</p>' });
    expect(fakeRock.value(3, 'AUDIO')).toBe('<p>Fresh</p>');
  });

  it('is saved without a write when someone else already made the same change', async () => {
    fakeRock.setValue(1, 'AUDIO', '<p>Same</p>');
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Same</p>' });
    expect(result).toMatchObject({ status: 'saved', value: '<p>Same</p>', history: { recorded: false, reason: 'unchanged' } });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('treats the same person chosen by both editors as already saved, not a conflict', async () => {
    const guid = '0b9c3f5e-0000-4000-8000-000000000001';
    fakeRock.setValue(2, 'PLATFORM', guid, 'Jane Doe');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'PLATFORM', baseValue: 'Jo Leader', value: guid });

    expect(result).toMatchObject({ status: 'saved', value: 'Jane Doe', history: { recorded: false, reason: 'unchanged' } });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('reports a conflict, without writing, when Rock now holds a malformed duration', async () => {
    fakeRock.setValue(2, 'DURATION', 'abc');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'duration', baseValue: '0', value: '25' });

    expect(result).toEqual({ status: 'conflict', itemId: 2, field: 'DURATION', theirs: 'abc', by: null });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(2, 'DURATION')).toBe('abc');
  });

  it('reports a conflict, without writing, when Rock now holds a malformed song id where there was none', async () => {
    fakeRock.setValue(1, 'SONGITEMID', 'not-a-song');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'songItemId', baseValue: '', value: '12' });

    expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'SONGITEMID', theirs: 'not-a-song', by: null });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(1, 'SONGITEMID')).toBe('not-a-song');
  });

  it.each([
    ['a malformed duration', 2, 'duration', 'DURATION', 'abc', '0', '25'],
    ['a song id the loader read as 12', 1, 'songItemId', 'SONGITEMID', '12abc', '12', '42'],
  ])('resolves %s malformed at load: one conflict with the raw text, then a resend from it writes', async (_label, itemId, field, key, raw, loadedBase, value) => {
    fakeRock.setValue(itemId, key, raw);

    const first = await saveField({ channelId: MNL_CHANNEL, itemId, field, baseValue: loadedBase, value });
    expect(first).toEqual({ status: 'conflict', itemId, field: key, theirs: raw, by: null });
    expect(fakeRock.dataWrites()).toEqual([]);

    const resent = await saveField({ channelId: MNL_CHANNEL, itemId, field, baseValue: raw, value });
    expect(resent).toMatchObject({ status: 'saved', itemId, field: key, value });
    expect(fakeRock.value(itemId, key)).toBe(value);
  });

  it('compares durations as numbers and writes the DURATION attribute', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'duration', baseValue: '20.0', value: '25' });
    expect(result).toMatchObject({ status: 'saved', field: 'DURATION', value: '25' });
    expect(fakeRock.value(2, 'DURATION')).toBe('25');
  });

  it('saves the title to the rich attribute and the plain Rock title', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'title', baseValue: '<p>Welcome</p>', value: '<p>Welcome <em>home</em></p>' });
    expect(result).toMatchObject({ status: 'saved', field: 'ACTIVITYTITLE', value: '<p>Welcome <em>home</em></p>' });
    expect(fakeRock.items.get(1)?.Title).toBe('Welcome home');
  });

  it('matches a person base against the readable name Rock keeps beside an alias GUID', async () => {
    fakeRock.setValue(2, 'PLATFORM', '0b9c3f5e-0000-4000-8000-000000000001', 'Jo Leader');
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 2, field: 'PLATFORM', baseValue: 'Jo Leader', value: 'Sam Host' });
    expect(result).toMatchObject({ status: 'saved', value: 'Sam Host' });
  });
});

describe('saveField when Rock normalises the value it stores', () => {
  function normaliseAudio() {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', String((body as any).Value).replace('<b>', '<strong>').replace('</b>', '</strong>'));
    };
    return () => {
      fakeRock.patch = originalPatch;
    };
  }

  it('returns and records the normalised read-back', async () => {
    const store = configureStore();
    const restore = normaliseAudio();
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><b>Off</b></p>' });
      expect(result).toMatchObject({ status: 'saved', value: '<p><strong>Off</strong></p>', history: { recorded: true } });
      expect(store.appended[0].p_entries[0]).toMatchObject({ after_value: '<p><strong>Off</strong></p>' });
    } finally {
      restore();
    }
  });

  it.each([
    ['with the store', true],
    ['without the store', false],
  ])('treats a retry of a save Rock already stored (re-encoded) as saved, %s, and writes nothing more', async (_label, withStore) => {
    const store = withStore ? configureStore() : null;
    const restore = normaliseAudio();
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><b>Off</b></p>' };
      await saveField(input);
      fakeRock.writes = [];

      const retry = await saveField(input);

      expect(retry).toEqual({
        status: 'saved',
        itemId: 1,
        field: 'AUDIO',
        value: '<p><strong>Off</strong></p>',
        history: { recorded: false, reason: 'unchanged' },
      });
      expect(fakeRock.dataWrites()).toEqual([]);
      if (store) expect(store.appended).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it('treats a retry as saved when Rock re-encoded an inline style', async () => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      // Rock rewrites the inline style (spacing, colour as hex, trailing semicolon).
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', '<p><span style="color:#ff0000;">Off</span></p>');
    };
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: red">Off</span></p>' };
      const first = await saveField(input);
      expect(first).toMatchObject({ status: 'saved', value: '<p><span style="color:#ff0000;">Off</span></p>', history: { recorded: true } });
      fakeRock.writes = [];

      const retry = await saveField(input);

      expect(retry).toEqual({
        status: 'saved',
        itemId: 1,
        field: 'AUDIO',
        value: '<p><span style="color:#ff0000;">Off</span></p>',
        history: { recorded: false, reason: 'unchanged' },
      });
      expect(fakeRock.dataWrites()).toEqual([]);
      expect(store.appended).toHaveLength(1);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('conflicts on a stale same-actor formatting edit and writes nothing', async () => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      // Rock rewrites the inline style, which the markup comparison does not treat as equal.
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', '<p><span style="color:#ff0000;">Off</span></p>');
    };
    try {
      const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: red">Off</span></p>' };
      const first = await saveField(input);
      expect(first).toMatchObject({ status: 'saved', value: '<p><span style="color:#ff0000;">Off</span></p>', history: { recorded: true } });
      fakeRock.writes = [];

      const retry = await saveField({ ...input, value: '<p><strong>Off</strong></p>' });

      expect(retry).toMatchObject({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs: '<p><span style="color:#ff0000;">Off</span></p>' });
      expect(fakeRock.dataWrites()).toEqual([]);
      expect(store.appended).toHaveLength(1);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('writes a bold-only edit based on the current value', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><strong>Mics on</strong></p>' });
    expect(result).toMatchObject({ status: 'saved', value: '<p><strong>Mics on</strong></p>' });
    expect(fakeRock.dataWrites()).toEqual([
      { method: 'PATCH', url: expect.stringMatching(/^\/AttributeValues\/\d+$/), body: { Value: '<p><strong>Mics on</strong></p>' } },
    ]);
  });

  it('returns saved without writing for an exact retry', async () => {
    const input = { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><strong>Mics on</strong></p>' };
    expect(await saveField(input)).toMatchObject({ status: 'saved' });
    fakeRock.writes = [];
    expect(await saveField(input)).toMatchObject({ status: 'saved', value: input.value });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([
    ['bold', '<p><strong>Off</strong></p>'],
    ['a different colour', '<p><span style="color:#0000ff;">Off</span></p>'],
    ['italic in place of a colour', '<p><em>Off</em></p>'],
  ])('reports a conflict, recording nothing, when a competing edit with the same text but %s lands before the read-back', async (_label, theirs) => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', theirs);
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: red">Off</span></p>' });

      expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs, by: null });
      expect(store.appended).toHaveLength(0);
      expect(fakeRock.value(1, 'AUDIO')).toBe(theirs);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('reports a conflict when a failed save finds a formatting-only competing edit in Rock', async () => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      if (!url.startsWith('/AttributeValues/')) return originalPatch(url, body);
      await originalPatch(url, body);
      fakeRock.setValue(1, 'AUDIO', '<p><strong>Off</strong></p>');
      throw new Error('Rock response lost');
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs: '<p><strong>Off</strong></p>', by: null });
      expect(store.appended).toHaveLength(0);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('reports a conflict for a stale base when Rock holds the same text with other formatting, even from the same person', async () => {
    const store = configureStore();
    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><strong>Off</strong></p>' });
    fakeRock.writes = [];

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><em>Off</em></p>' });

    expect(result).toMatchObject({ status: 'conflict', theirs: '<p><strong>Off</strong></p>', by: { personId: 505 } });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p><strong>Off</strong></p>');
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(store.appended).toHaveLength(1);
  });

  it('reports a re-encoding outside the known forms as a conflict rather than guessing it is this save', async () => {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (url.startsWith('/AttributeValues/')) fakeRock.setValue(1, 'AUDIO', '<p><span style="color:#ffa500;">Off</span></p>');
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><span style="color: orange">Off</span></p>' });
      expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs: '<p><span style="color:#ffa500;">Off</span></p>', by: null });
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('reports a conflict, without writing again, when a competing V3 write lands between the write and the read-back', async () => {
    const store = configureStore();
    const originalPatch = fakeRock.patch;
    let competed = false;
    fakeRock.patch = async (url, body) => {
      await originalPatch(url, body);
      if (!competed && url.startsWith('/AttributeValues/')) {
        competed = true;
        // Another editor's V3 save from the bulk/plan path lands right after ours.
        fakeRock.setValue(1, 'AUDIO', '<p>Competing V3 edit</p>');
      }
    };
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

      expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Competing V3 edit</p>' });
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Competing V3 edit</p>');
      expect(fakeRock.dataWrites().filter((w) => w.url.startsWith('/AttributeValues/'))).toHaveLength(1);
      expect(store.appended).toHaveLength(0);
    } finally {
      fakeRock.patch = originalPatch;
    }
  });

  it('still reports a conflict when the same person saves a different value from the same old base (two tabs)', async () => {
    configureStore();
    const restore = normaliseAudio();
    try {
      await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><b>Off</b></p>' });
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Something else</p>' });
      expect(result).toMatchObject({ status: 'conflict', theirs: '<p><strong>Off</strong></p>', by: { personId: 505 } });
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p><strong>Off</strong></p>');
    } finally {
      restore();
    }
  });

  it('still reports a conflict to another person editing from the same old base', async () => {
    configureStore();
    const restore = normaliseAudio();
    try {
      await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p><b>Off</b></p>' });
      mockSession.mockResolvedValue({ ...editorSession('MNL'), personId: 808, personIds: [808], contact: { id: 808, fullName: 'Cy Second' } });

      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

      expect(result).toMatchObject({ status: 'conflict', theirs: '<p><strong>Off</strong></p>', by: { personId: 505, displayName: 'Ada Editor' } });
    } finally {
      restore();
    }
  });

  it('reports a conflict when the caller\'s save was later replaced outside V3', async () => {
    configureStore();
    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
    fakeRock.setValue(1, 'AUDIO', '<p>Classic editor</p>');

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });

    expect(result).toMatchObject({ status: 'conflict', theirs: '<p>Classic editor</p>', by: null });
  });
});

describe('saveField rich text', () => {
  it.each([
    ['a script tag', '<p>hi</p><script>alert(1)</script>'],
    ['an event handler', '<p onclick="alert(1)">hi</p>'],
    ['a javascript link', '<a href="javascript:alert(1)">x</a>'],
    ['an image', '<img src=x onerror=alert(1)>'],
  ])('rejects unsanitised rich text with %s and writes nothing', async (_label, value) => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value });
    expect(result).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('rejects an empty title', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'title', baseValue: '<p>Welcome</p>', value: '<p> </p>' });
    expect(result).toMatchObject({ status: 'failed', reason: 'rejected', error: 'Title is required.' });
  });
});

describe('saveField change history', () => {
  it('records the change set through the V3 store after a write', async () => {
    const store = configureStore();

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

    expect(result).toMatchObject({ status: 'saved', history: { recorded: true, revision: 1 } });
    expect(store.appended).toHaveLength(1);
    expect(store.appended[0]).toMatchObject({
      p_channel_id: MNL_CHANNEL,
      p_actor_person_id: 505,
      p_actor_display_name: 'Ada Editor',
      p_entries: [{ item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Off</p>' }],
    });
  });

  it('keeps the Rock write when recording history fails', async () => {
    configureStore({ failAppend: true });

    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

    expect(result).toMatchObject({ status: 'saved', value: '<p>Off</p>', history: { recorded: false, reason: 'error' } });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Off</p>');
  });

  it('records nothing for a conflict', async () => {
    const store = configureStore();
    fakeRock.setValue(1, 'AUDIO', '<p>Theirs</p>');
    await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Mine</p>' });
    expect(store.appended).toHaveLength(0);
  });

  const attributeWrites = () => fakeRock.dataWrites().filter((w) => w.url.startsWith('/AttributeValues/'));
  const failAttributePatch = (options: { commit: boolean; competing?: string }) => {
    const originalPatch = fakeRock.patch;
    fakeRock.patch = async (url, body) => {
      if (!url.startsWith('/AttributeValues/')) return originalPatch(url, body);
      if (options.commit) await originalPatch(url, body);
      else fakeRock.writes.push({ method: 'PATCH', url, body });
      if (options.competing) fakeRock.setValue(1, 'AUDIO', options.competing);
      throw new Error('Rock response lost');
    };
    return () => {
      fakeRock.patch = originalPatch;
    };
  };

  it('reports and records a write Rock committed even when the save then fails', async () => {
    const store = configureStore();
    const restore = failAttributePatch({ commit: true });
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'saved', itemId: 1, field: 'AUDIO', value: '<p>Off</p>', history: { recorded: true, revision: 1 } });
      expect(attributeWrites()).toHaveLength(1);
      expect(store.appended).toHaveLength(1);
      expect(store.appended[0].p_entries).toEqual([
        expect.objectContaining({ item_id: 1, field_key: 'AUDIO', before_value: '<p>Mics on</p>', after_value: '<p>Off</p>' }),
      ]);
    } finally {
      restore();
    }
  });

  it('reports and records a write Rock committed when the write step then throws (a post-write lease check)', async () => {
    const store = configureStore();
    const bulk = jest.requireActual<typeof import('@/server-actions/rockBulkSaveRunsheetItems')>('@/server-actions/rockBulkSaveRunsheetItems');
    const real = bulk.rockBulkSaveRunsheetItems;
    const throwing = jest.spyOn(bulk, 'rockBulkSaveRunsheetItems').mockImplementationOnce(async (...args) => {
      await real(...args);
      throw new Error('Field lease lost after the write');
    });
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(throwing).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ status: 'saved', itemId: 1, field: 'AUDIO', value: '<p>Off</p>', history: { recorded: true, revision: 1 } });
      expect(attributeWrites()).toHaveLength(1);
      expect(store.appended).toHaveLength(1);
    } finally {
      throwing.mockRestore();
    }
  });

  it('fails, recording nothing, when the write step throws before reaching Rock', async () => {
    const store = configureStore();
    const bulk = jest.requireActual<typeof import('@/server-actions/rockBulkSaveRunsheetItems')>('@/server-actions/rockBulkSaveRunsheetItems');
    const throwing = jest.spyOn(bulk, 'rockBulkSaveRunsheetItems').mockRejectedValueOnce(new Error('Field lease lost before the write'));
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
      expect(store.appended).toHaveLength(0);
    } finally {
      throwing.mockRestore();
    }
  });

  it('still fails, recording nothing, when the failed save did not reach Rock', async () => {
    const store = configureStore();
    const restore = failAttributePatch({ commit: false });
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'failed', reason: 'rock-error', error: expect.any(String) });
      expect(attributeWrites()).toHaveLength(1);
      expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
      expect(store.appended).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('reports a conflict, recording nothing, when a failed save finds another editor\'s value in Rock', async () => {
    const store = configureStore();
    const restore = failAttributePatch({ commit: false, competing: '<p>Theirs</p>' });
    try {
      const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Off</p>' });

      expect(result).toEqual({ status: 'conflict', itemId: 1, field: 'AUDIO', theirs: '<p>Theirs</p>', by: null });
      expect(store.appended).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('rejects malformed input before touching Rock', async () => {
    const result = await saveField({ channelId: -1, itemId: 1, field: 'AUDIO', baseValue: '', value: '' });
    expect(result).toMatchObject({ status: 'failed', reason: 'invalid' });
    expect(mockSession).not.toHaveBeenCalled();
  });
});

describe('runSaveField trace for a copy', () => {
  const GUID = '3f2b6c1e-8d4a-4b7e-9c55-0a1b2c3d4e5f';
  /** A field lock held in a fake Redis, which a test can let expire to stand in for a lease that ran out. */
  function fakeLease() {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let holder = '';
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') {
        if (holder) return null;
        holder = String(cmd[2]);
        return 'OK' as never;
      }
      if (holder !== cmd[4]) return 0 as never;
      if (!String(cmd[1]).includes('pexpire')) holder = '';
      return 1 as never;
    });
    return { expire: () => { holder = ''; } };
  }
  async function run(input: { itemId: number; field: string; baseValue: string | null; value: string }, trace: SaveTrace, options?: SaveFieldOptions) {
    const { gateEdit, runSaveField } = await import('./operations');
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error(gate.failure.error);
    return runSaveField(gate.ctx, input, undefined, trace, options);
  }

  it('records the stored value a write replaced: a person alias GUID, not the name it displays', async () => {
    fakeRock.setValue(2, 'PLATFORM', GUID, 'Jo Leader');
    const trace: SaveTrace = {};
    const result = await run({ itemId: 2, field: 'PLATFORM', baseValue: 'Jo Leader', value: 'Sam Leader' }, trace);
    expect(result).toMatchObject({ status: 'saved' });
    expect(trace.attempt).toEqual({ key: 'PLATFORM', kind: 'person', before: { value: GUID }, wrote: 'Sam Leader', confirmed: true });
  });

  it('records the two stored parts of a title', async () => {
    const trace: SaveTrace = {};
    await run({ itemId: 3, field: 'ACTIVITYTITLE', baseValue: '<p>Sermon</p>', value: '<p>Message</p>' }, trace);
    expect(trace.attempt).toEqual({ key: 'ACTIVITYTITLE', kind: 'title', before: { value: '<p>Sermon</p>', title: 'Sermon' }, wrote: '<p>Message</p>', confirmed: true });
  });

  /** Runs `mutate` right after the first read of an item, standing in for an edit made in the classic editor. */
  function editAfterFirstRead(itemId: number, mutate: () => void) {
    const { get } = fakeRock;
    let hit = false;
    fakeRock.get = async (url, params) => {
      const rows = await get(url, params);
      if (!hit && isItemRead(url, params, itemId)) { hit = true; mutate(); }
      return rows;
    };
    return () => { fakeRock.get = get; };
  }

  it('records the freshest value: an edit between the first read and the write is the value a rollback restores', async () => {
    const restore = editAfterFirstRead(3, () => { fakeRock.items.get(3)!.Title = 'Sermon (edited)'; });
    const trace: SaveTrace = {};
    try {
      await run({ itemId: 3, field: 'ACTIVITYTITLE', baseValue: '<p>Sermon</p>', value: '<p>Message</p>' }, trace);
    } finally {
      restore();
    }
    expect(trace.attempt?.before).toEqual({ value: '<p>Sermon</p>', title: 'Sermon (edited)' });
  });

  it('treats a change to the field since the first read as a conflict, writing nothing', async () => {
    const restore = editAfterFirstRead(3, () => fakeRock.setValue(3, 'DURATION', '30'));
    const trace: SaveTrace = {};
    try {
      expect(await run({ itemId: 3, field: 'DURATION', baseValue: '35', value: '40' }, trace)).toMatchObject({ status: 'conflict', theirs: '30' });
    } finally {
      restore();
    }
    expect(trace.attempt).toBeUndefined();
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(3, 'DURATION')).toBe('30');
  });

  it('with a raw person base, refuses a key that appears just before the write under the same shown name', async () => {
    fakeRock.setValue(2, 'PLATFORM', 'Jo Leader');
    const restore = editAfterFirstRead(2, () => fakeRock.setValue(2, 'PLATFORM', GUID, 'Jo Leader'));
    const trace: SaveTrace = {};
    try {
      const input = { itemId: 2, field: 'PLATFORM', baseValue: 'Jo Leader', value: 'Sam Leader' };
      expect(await run(input, trace, { rawPersonBase: true })).toMatchObject({ status: 'conflict', theirs: 'Jo Leader' });
    } finally {
      restore();
    }
    expect(trace.attempt).toBeUndefined();
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(2, 'PLATFORM')).toBe(GUID);
  });

  it('keeps a Rock write error when the read-back shows another editor\'s value, and marks the write as unconfirmed', async () => {
    const { patch } = fakeRock;
    fakeRock.patch = async (url, body) => {
      if (/^\/AttributeValues\/\d+$/.test(url)) {
        fakeRock.setValue(3, 'DURATION', '99');
        throw new Error('Rock API error: 500');
      }
      return patch(url, body);
    };
    const trace: SaveTrace = {};
    try {
      expect(await run({ itemId: 3, field: 'DURATION', baseValue: '35', value: '40' }, trace)).toMatchObject({ status: 'conflict', theirs: '99' });
    } finally {
      fakeRock.patch = patch;
    }
    expect(trace.rockError).toBe('Failed to save changes to Rock.');
    expect(trace.attempt).toMatchObject({ key: 'DURATION', confirmed: false });
  });

  it('records no write when the lease is lost before one is sent, even if another editor set the same value meanwhile', async () => {
    const lease = fakeLease();
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const reading = new Promise<void>((resolve) => { entered = resolve; });
    const { get } = fakeRock;
    let paused = false;
    fakeRock.get = async (url, params) => {
      if (!paused && url === '/AttributeValues') { paused = true; entered(); await waiting; }
      return get(url, params);
    };
    const { saveField: save } = await import('./saveField');
    const trace: SaveTrace = {};
    try {
      const pending = run({ itemId: 3, field: 'DURATION', baseValue: '35', value: '40' }, trace);
      await reading;
      lease.expire();
      expect(await save({ channelId: MNL_CHANNEL, itemId: 3, field: 'DURATION', baseValue: '35', value: '40' })).toMatchObject({ status: 'saved' });
      unblock();
      expect(await pending).toMatchObject({ status: 'conflict', theirs: '40' });
    } finally { unblock(); fakeRock.get = get; }
    expect(trace.attempt).toBeUndefined();
    expect(fakeRock.dataWrites()).toHaveLength(1);
  });

  it('records nothing when nothing was written', async () => {
    const conflict: SaveTrace = {};
    expect(await run({ itemId: 3, field: 'DURATION', baseValue: '10', value: '40' }, conflict)).toMatchObject({ status: 'conflict' });
    expect(conflict.attempt).toBeUndefined();

    const same: SaveTrace = {};
    expect(await run({ itemId: 3, field: 'DURATION', baseValue: '10', value: '35' }, same)).toMatchObject({ status: 'saved', history: { reason: 'unchanged' } });
    expect(same.attempt).toBeUndefined();
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('records no write when access is denied before one is sent, even if another editor set the same value meanwhile', async () => {
    // The edit gate is checked again just before the write; the caller has lost edit access by then.
    const restore = editAfterFirstRead(3, () => { fakeRock.setValue(3, 'DURATION', '40'); mockSession.mockResolvedValue(viewerSession()); });
    const trace: SaveTrace = {};
    try {
      expect(await run({ itemId: 3, field: 'DURATION', baseValue: '35', value: '40' }, trace)).toMatchObject({ status: 'failed', reason: 'unauthorized' });
    } finally {
      restore();
    }
    expect(trace.attempt).toBeUndefined();
    expect(trace.rockError).toBeUndefined();
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('records no write when a read the write needs fails, even if another editor set the same value meanwhile', async () => {
    const { get } = fakeRock;
    fakeRock.get = async (url, params) => {
      if (url === '/AttributeValues') {
        fakeRock.setValue(3, 'DURATION', '40');
        throw new Error('Rock API error: 500');
      }
      return get(url, params);
    };
    const trace: SaveTrace = {};
    try {
      expect(await run({ itemId: 3, field: 'DURATION', baseValue: '35', value: '40' }, trace)).toMatchObject({ status: 'failed', reason: 'rock-error' });
    } finally {
      fakeRock.get = get;
    }
    expect(trace.attempt).toBeUndefined();
    expect(trace.rockError).toBeUndefined();
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('keeps the attempt of a write that landed and timed out while the lease was lost, so a rollback can check it', async () => {
    const lease = fakeLease();
    const { patch } = fakeRock;
    fakeRock.patch = async (url, body) => {
      const done = await patch(url, body);
      if (/^\/AttributeValues\/\d+$/.test(url)) {
        lease.expire();
        throw new Error('timeout');
      }
      return done;
    };
    const trace: SaveTrace = {};
    try {
      expect(await run({ itemId: 3, field: 'DURATION', baseValue: '35', value: '40' }, trace)).toMatchObject({ status: 'conflict', theirs: '40' });
    } finally {
      fakeRock.patch = patch;
    }
    expect(trace.attempt).toEqual({ key: 'DURATION', kind: 'duration', before: { value: '35' }, confirmed: false });
    expect(trace.rockError).toBeDefined();
    expect(fakeRock.value(3, 'DURATION')).toBe('40');
    const { gateEdit, rollbackCopiedField } = await import('./operations');
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error(gate.failure.error);
    expect(await rollbackCopiedField(gate.ctx, { ...trace.attempt!, itemId: 3, written: '40' })).toBe('restored');
    expect(fakeRock.value(3, 'DURATION')).toBe('35');
  });

  it('does not take the before-value as the writer\'s own reads begin: an edit during them is a conflict, not a value to overwrite', async () => {
    const { get } = fakeRock;
    fakeRock.get = async (url, params) => {
      if (url === '/AttributeValues') fakeRock.setValue(3, 'DURATION', '30');
      return get(url, params);
    };
    const trace: SaveTrace = {};
    try {
      expect(await run({ itemId: 3, field: 'DURATION', baseValue: '35', value: '40' }, trace)).toMatchObject({ status: 'conflict', theirs: '30' });
    } finally {
      fakeRock.get = get;
    }
    expect(trace.attempt).toBeUndefined();
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(3, 'DURATION')).toBe('30');
  });

  it('records no stored identity when the lease is lost before a newer person GUID is read back', async () => {
    const lease = fakeLease();
    const NEWER = '9a8b7c6d-1111-4222-8333-444455556666';
    fakeRock.setValue(2, 'PLATFORM', GUID, 'Jo Leader');
    const { patch } = fakeRock;
    fakeRock.patch = async (url, body) => {
      const done = await patch(url, body);
      if (/^\/AttributeValues\/\d+$/.test(url)) {
        lease.expire();
        fakeRock.setValue(2, 'PLATFORM', NEWER, 'Sam Leader');
      }
      return done;
    };
    const trace: SaveTrace = {};
    try {
      expect(await run({ itemId: 2, field: 'PLATFORM', baseValue: 'Jo Leader', value: 'Sam Leader' }, trace)).toMatchObject({ status: 'saved' });
    } finally {
      fakeRock.patch = patch;
    }
    expect(trace.attempt).toMatchObject({ key: 'PLATFORM', before: { value: GUID } });
    expect(trace.attempt?.wrote).toBeUndefined();
    const { gateEdit, rollbackCopiedField } = await import('./operations');
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error(gate.failure.error);
    expect(await rollbackCopiedField(gate.ctx, { ...trace.attempt!, itemId: 2, written: 'Sam Leader' })).toBe('unknown');
    expect(fakeRock.value(2, 'PLATFORM')).toBe(NEWER);
  });

  it('does not record a person read-back if the lease expires during that read', async () => {
    const lease = fakeLease();
    const NEWER = '9a8b7c6d-1111-4222-8333-444455556666';
    fakeRock.setValue(2, 'PLATFORM', GUID, 'Jo Leader');
    const { get, patch } = fakeRock;
    let written = false;
    fakeRock.patch = async (url, body) => {
      const result = await patch(url, body);
      if (/^\/AttributeValues\/\d+$/.test(url)) written = true;
      return result;
    };
    fakeRock.get = async (url, params) => {
      const result = await get(url, params);
      if (written && isItemRead(url, params, 2)) {
        written = false;
        lease.expire();
        fakeRock.setValue(2, 'PLATFORM', NEWER, 'Sam Leader');
      }
      return result;
    };
    const trace: SaveTrace = {};
    try {
      await run({ itemId: 2, field: 'PLATFORM', baseValue: 'Jo Leader', value: 'Sam Leader' }, trace);
    } finally {
      fakeRock.get = get;
      fakeRock.patch = patch;
    }
    expect(trace.attempt?.wrote).toBeUndefined();
    const { gateEdit, rollbackCopiedField } = await import('./operations');
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error(gate.failure.error);
    expect(await rollbackCopiedField(gate.ctx, { ...trace.attempt!, itemId: 2, written: 'Sam Leader' })).toBe('unknown');
    expect(fakeRock.value(2, 'PLATFORM')).toBe(NEWER);
  });

  it('reports a newer value after a confirmed read-back of an errored write', async () => {
    fakeRock.setValue(3, 'DURATION', '50');
    const { gateEdit, rollbackCopiedField } = await import('./operations');
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error(gate.failure.error);
    expect(await rollbackCopiedField(gate.ctx, { itemId: 3, key: 'DURATION', kind: 'duration', before: { value: '35' }, written: '40', wrote: '40', confirmed: false })).toBe('changed');
    expect(fakeRock.value(3, 'DURATION')).toBe('50');
  });

  it('restores Duration using the fallback attribute ID when the column is missing', async () => {
    const { get } = fakeRock;
    fakeRock.get = async (url, params) => {
      const result = await get(url, params);
      return url === '/Attributes' ? result.filter((attr: { Key: string }) => attr.Key !== 'DURATION') : result;
    };
    const trace: SaveTrace = {};
    try {
      expect(await run({ itemId: 3, field: 'DURATION', baseValue: '35', value: '40' }, trace)).toMatchObject({ status: 'saved' });
      expect(fakeRock.value(3, 'DURATION')).toBe('40');
      const { gateEdit, rollbackCopiedField } = await import('./operations');
      const gate = await gateEdit(MNL_CHANNEL);
      if (!gate.ok) throw new Error(gate.failure.error);
      expect(await rollbackCopiedField(gate.ctx, { ...trace.attempt!, itemId: 3, written: '40' })).toBe('restored');
      expect(fakeRock.value(3, 'DURATION')).toBe('35');
    } finally {
      fakeRock.get = get;
    }
  });

  it('names a person write whose stored identity could not be read back as unconfirmed, and writes nothing, when Rock stores a different GUID', async () => {
    const OLD = '3f2b6c1e-8d4a-4b7e-9c55-0a1b2c3d4e5f';
    const STORED = '9a8b7c6d-1111-4222-8333-444455556666';
    fakeRock.setValue(2, 'PLATFORM', STORED, 'Sam Leader');
    const { gateEdit, rollbackCopiedField } = await import('./operations');
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error(gate.failure.error);
    // The read-back failed, so what the copy stored is unknown: a stored GUID cannot be matched to the name it sent.
    const outcome = await rollbackCopiedField(gate.ctx, { itemId: 2, key: 'PLATFORM', kind: 'person', before: { value: OLD }, written: 'Sam Leader', confirmed: false });
    expect(outcome).toBe('unknown');
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(2, 'PLATFORM')).toBe(STORED);
  });

  it('does not write a rollback over an edit saved while its live read was stalled past the lease', async () => {
    const lease = fakeLease();
    fakeRock.setValue(3, 'DURATION', '40');
    const { gateEdit, rollbackCopiedField } = await import('./operations');
    const gate = await gateEdit(MNL_CHANNEL);
    if (!gate.ok) throw new Error(gate.failure.error);
    let unblock!: () => void;
    let stalled!: () => void;
    const waiting = new Promise<void>((resolve) => { unblock = resolve; });
    const reading = new Promise<void>((resolve) => { stalled = resolve; });
    const { get } = fakeRock;
    let reads = 0;
    fakeRock.get = async (url, params) => {
      const rows = await get(url, params);
      // The rollback's second read of the item is its live read of the field: it returns the old value late.
      if (isItemRead(url, params, 3) && ++reads === 2) { stalled(); await waiting; }
      return rows;
    };
    try {
      const pending = rollbackCopiedField(gate.ctx, { itemId: 3, key: 'DURATION', kind: 'duration', before: { value: '35' }, written: '40', wrote: '40', confirmed: true });
      await reading;
      lease.expire();
      expect(await saveField({ channelId: MNL_CHANNEL, itemId: 3, field: 'DURATION', baseValue: '40', value: '50' })).toMatchObject({ status: 'saved' });
      unblock();
      expect(await pending).toBe('unknown');
    } finally {
      unblock();
      fakeRock.get = get;
    }
    expect(fakeRock.value(3, 'DURATION')).toBe('50');
    expect(fakeRock.dataWrites()).toHaveLength(1);
  });
});

describe('saveField restoring a song of "0" (music, no song yet)', () => {
  const song = { channelId: MNL_CHANNEL, itemId: 2, field: 'SONGITEMID', baseValue: '555', value: '0' };

  it('stores "0" in Rock when the restoring flag is set', async () => {
    const result = await saveField({ ...song, restoring: true });

    expect(result).toMatchObject({ status: 'saved', value: '0' });
    expect(fakeRock.value(2, 'SONGITEMID')).toBe('0');
  });

  it('stores "0" on an activity Rock holds no song value row for', async () => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId: 1, field: 'SONGITEMID', baseValue: '', value: '0', restoring: true });

    expect(result).toMatchObject({ status: 'saved', value: '0' });
    expect(fakeRock.value(1, 'SONGITEMID')).toBe('0');
  });

  it.each([{}, { restoring: false }])('still refuses "0" with %j', async (flag) => {
    const result = await saveField({ ...song, ...flag });

    expect(result).toEqual({ status: 'failed', reason: 'rejected', error: 'Invalid song.' });
    expect(fakeRock.value(2, 'SONGITEMID')).toBe('555');
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it.each([
    [2, 'SONGITEMID', '555', 'abc'],
    [2, 'SONGITEMID', '555', '-1'],
    [2, 'SONGITEMID', '555', ' 0'],
    [2, 'DURATION', '20', ''],
    [2, 'ACTIVITYTITLE', '<p>Worship</p>', '<p></p>'],
    [1, 'AUDIO', '<p>Mics on</p>', '<script>x</script>'],
  ])('refuses every other invalid value while restoring (item %i %s)', async (itemId, field, baseValue, value) => {
    const result = await saveField({ channelId: MNL_CHANNEL, itemId, field, baseValue, value, restoring: true });

    expect(result).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('keeps the check against live Rock: a song changed since is left as it is', async () => {
    fakeRock.setValue(2, 'SONGITEMID', '777');

    expect(await saveField({ ...song, restoring: true })).toMatchObject({ status: 'conflict', theirs: '777' });
    expect(fakeRock.value(2, 'SONGITEMID')).toBe('777');
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('does not treat an empty base value as the stored "0"', async () => {
    fakeRock.setValue(2, 'SONGITEMID', '0');

    expect(await saveField({ ...song, baseValue: '', value: '555' })).toMatchObject({ status: 'conflict', theirs: '0' });
    expect(fakeRock.value(2, 'SONGITEMID')).toBe('0');
  });

  it('gives a viewer no more with the flag', async () => {
    mockSession.mockResolvedValue(viewerSession());

    expect(await saveField({ ...song, restoring: true })).toMatchObject({ status: 'failed', reason: 'unauthorized' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('is not a flag the offline batch passes on', async () => {
    const result = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [{ opId: 'a', kind: 'saveField', itemId: 2, field: 'SONGITEMID', baseValue: '555', value: '0', restoring: true } as never],
    });

    expect(result.results[0].result).toEqual({ status: 'failed', reason: 'rejected', error: 'Invalid song.' });
    expect(fakeRock.value(2, 'SONGITEMID')).toBe('555');
  });
});
