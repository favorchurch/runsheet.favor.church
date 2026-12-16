import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import {
  fetchActiveChannelPresence,
  fetchChannelChangeLog,
  fetchChannelCurrentRevision,
  upsertChannelPresence,
} from '@/server-actions/v3/internal/storeRepository';
import { CHANGE_LOG_PAGE } from '@/v3/awareness/changeLogPages';
import { v3PollChannel } from './awareness';

jest.mock('server-only', () => ({}));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  PG_INT4_MAX: 2_147_483_647,
  POLL_ACCESS: { cachedGrowSchedules: true, cachedChannelName: true },
  requireV3ChannelViewAccess: jest.fn(),
}));
jest.mock('@/server-actions/v3/internal/postgrestClient', () => ({ getV3StoreConfig: jest.fn() }));
jest.mock('@/server-actions/v3/internal/storeRepository', () => ({
  upsertChannelPresence: jest.fn(),
  fetchActiveChannelPresence: jest.fn(),
  fetchChannelChangeLog: jest.fn(),
  fetchChannelCurrentRevision: jest.fn(),
}));

const access = jest.mocked(requireV3ChannelViewAccess);
const config = jest.mocked(getV3StoreConfig);
const upsert = jest.mocked(upsertChannelPresence);
const active = jest.mocked(fetchActiveChannelPresence);
const changes = jest.mocked(fetchChannelChangeLog);
const revision = jest.mocked(fetchChannelCurrentRevision);
const CONFIG = { url: 'https://store.test', key: 'k' } as never;
const actor = { personId: 7, displayName: 'Bea' };

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  config.mockReturnValue(CONFIG);
  access.mockResolvedValue({ allowed: true, session: {} as never, actor, channelName: 'MNL', canEdit: false });
  upsert.mockImplementation(async (_c, p) => ({ channelId: p.channelId, personId: 7, displayName: 'Bea', mode: p.mode, editingItemId: p.editingItemId ?? null, lastHeartbeatAt: '', expiresAt: '' }));
  active.mockResolvedValue([]);
  changes.mockResolvedValue([]);
  revision.mockResolvedValue(9);
});

describe('v3PollChannel', () => {
  it('checks access once with the poll options, then records presence and reads the changes since', async () => {
    const result = await v3PollChannel({ channelId: 41, mode: 'viewing', editingItemId: null, sinceRevision: 6 });
    expect(access).toHaveBeenCalledTimes(1);
    expect(access).toHaveBeenCalledWith(41, { cachedGrowSchedules: true, cachedChannelName: true });
    expect(changes).toHaveBeenCalledWith(CONFIG, 41, { sinceRevision: 6, limit: CHANGE_LOG_PAGE });
    expect(result).toEqual({
      presence: { success: true, available: true, entry: expect.objectContaining({ personId: 7 }), activeUsers: [] },
      changes: { success: true, available: true, currentRevision: 9, entries: [] },
    });
  });

  it('records a viewer who asks to edit as viewing', async () => {
    await v3PollChannel({ channelId: 41, mode: 'editing', editingItemId: 12, sinceRevision: 0 });
    expect(upsert).toHaveBeenCalledWith(CONFIG, expect.objectContaining({ mode: 'viewing', editingItemId: null }));
  });

  it('records an editor editing an item', async () => {
    access.mockResolvedValue({ allowed: true, session: {} as never, actor, channelName: 'MNL', canEdit: true });
    await v3PollChannel({ channelId: 41, mode: 'editing', editingItemId: 12, sinceRevision: 0 });
    expect(upsert).toHaveBeenCalledWith(CONFIG, expect.objectContaining({ mode: 'editing', editingItemId: 12 }));
  });

  it('a refused caller gets both refusals and nothing is read or written', async () => {
    access.mockResolvedValue({ allowed: false, error: 'No access', notFound: true });
    const result = await v3PollChannel({ channelId: 41, mode: 'viewing', sinceRevision: 0 });
    expect(result).toEqual({
      presence: { success: false, available: false, error: 'No access' },
      changes: { success: false, available: false, error: 'No access' },
    });
    expect(upsert).not.toHaveBeenCalled();
    expect(changes).not.toHaveBeenCalled();
  });

  it('rejects bad input before the access check', async () => {
    const result = await v3PollChannel({ channelId: -1, mode: 'viewing', sinceRevision: 0 });
    expect(result.presence.success).toBe(false);
    expect(result.changes.success).toBe(false);
    expect(access).not.toHaveBeenCalled();
  });

  it('an unconfigured store is unavailable on both sides', async () => {
    config.mockReturnValue(null);
    const result = await v3PollChannel({ channelId: 41, mode: 'viewing', sinceRevision: 0 });
    expect(result.presence).toMatchObject({ success: true, available: false, reason: 'unconfigured' });
    expect(result.changes).toMatchObject({ success: true, available: false, reason: 'unconfigured', entries: [] });
  });

  it('a failed change read still returns the heartbeat, and the reverse', async () => {
    changes.mockRejectedValue(new Error('store down'));
    let result = await v3PollChannel({ channelId: 41, mode: 'viewing', sinceRevision: 0 });
    expect(result.presence.success).toBe(true);
    expect(result.changes).toEqual({ success: false, available: true, error: 'Failed to load change history.' });

    changes.mockResolvedValue([]);
    upsert.mockRejectedValue(new Error('store down'));
    result = await v3PollChannel({ channelId: 41, mode: 'viewing', sinceRevision: 0 });
    expect(result.presence).toEqual({ success: false, available: true, error: 'Failed to update presence.' });
    expect(result.changes.success).toBe(true);
  });
});
