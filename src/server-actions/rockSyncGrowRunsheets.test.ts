import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CallerRefused, runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { REDIS_KEY_PREFIX } from '@/constants/server';
import { redisCommand, isRedisEnabled } from '@/server-actions/internal/redisClient';
import { rockCreateServiceRunsheet } from './rockCreateServiceRunsheet';
import { rockSyncGrowRunsheets, resetGrowSyncLockForTests } from './rockSyncGrowRunsheets';

jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/redisClient', () => ({ redisCommand: jest.fn(), isRedisEnabled: jest.fn() }));
jest.mock('./rockCreateServiceRunsheet', () => ({ rockCreateServiceRunsheet: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);
const mockCreate = jest.mocked(rockCreateServiceRunsheet);
const mockRedisEnabled = jest.mocked(isRedisEnabled);

const ical = 'BEGIN:VEVENT\r\nDTSTART:20991006T190000\r\nRDATE:20991013T190000\r\nEND:VEVENT';

beforeEach(() => {
  jest.resetAllMocks();
  resetGrowSyncLockForTests();
  mockRedisEnabled.mockReturnValue(false);
  mockCreate.mockResolvedValue({ success: true, id: 1 } as any);
  mockGet.mockImplementation((async (url: string) => {
    if (url === '/Schedules') return [{ Id: 477, Name: 'MNL Grow - Bible Essentials', iCalendarContent: ical }];
    if (url === '/ContentChannels') return [{ Name: 'MNL Grow - Bible Essentials // October 6, 2099 // 7PM' }];
    return [];
  }) as any);
});

describe('rockSyncGrowRunsheets', () => {
  it('does nothing for a user who cannot edit', async () => {
    mockSession.mockResolvedValue({ rolesMap: { viewer: ['1'] } } as any);
    expect(await rockSyncGrowRunsheets()).toEqual({ success: true, created: 0 });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('creates only the missing occurrence in MNL | ALL EVENTS (590)', async () => {
    mockSession.mockResolvedValue({ rolesMap: { growEditor: ['19108'] } } as any);
    expect(await rockSyncGrowRunsheets()).toEqual({ success: true, created: 1 });
    expect(mockCreate).toHaveBeenCalledWith('MNL Grow - Bible Essentials // October 13, 2099 // 7PM', 13, 590);
  });

  it.each([
    ['empty', '', 200], ['invalid JSON', 'not json', 200], ['null', 'null', 200],
    ['object', '{}', 200], ['string', '"text"', 200], ['HTTP error', 'error', 500],
  ])('stops when the list response is %s', async (_label, body, status) => {
    mockSession.mockResolvedValue({ rolesMap: { growEditor: ['19108'] } } as any);
    const realGet = jest.requireActual<typeof import('@/server-actions/internal/rockFetch')>('@/server-actions/internal/rockFetch').rockGet;
    const fetchMock = jest.fn(async () => new Response(body, { status }));
    global.fetch = fetchMock as any;
    mockGet.mockImplementation(((url: string, ...args: any[]) =>
      url === '/ContentChannels' ? realGet(url, args[0], args[1], args[2]) : Promise.resolve([{ Id: 477, Name: 'MNL Grow - Bible Essentials', iCalendarContent: ical }])) as any);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(await rockSyncGrowRunsheets()).toMatchObject({ success: false, created: 0 });
      expect(mockCreate).not.toHaveBeenCalled();
      expect(mockGet).toHaveBeenCalledWith('/ContentChannels', expect.any(Object), true, { mustBeList: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { error.mockRestore(); }
  });

  it('creates all missing runsheets for an empty list', async () => {
    mockSession.mockResolvedValue({ rolesMap: { growEditor: ['19108'] } } as any);
    const realGet = jest.requireActual<typeof import('@/server-actions/internal/rockFetch')>('@/server-actions/internal/rockFetch').rockGet;
    global.fetch = jest.fn(async () => new Response('[]')) as any;
    mockGet.mockImplementation(((url: string, ...args: any[]) =>
      url === '/ContentChannels' ? realGet(url, args[0], args[1], args[2]) : Promise.resolve([{ Id: 477, Name: 'MNL Grow - Bible Essentials', iCalendarContent: ical }])) as any);
    expect(await rockSyncGrowRunsheets()).toEqual({ success: true, created: 2 });
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockCreate).toHaveBeenCalledWith('MNL Grow - Bible Essentials // October 6, 2099 // 7PM', 13, 590);
    expect(mockCreate).toHaveBeenCalledWith('MNL Grow - Bible Essentials // October 13, 2099 // 7PM', 13, 590);
  });

  it('skips while another sync holds the lock', async () => {
    mockSession.mockResolvedValue({ rolesMap: { growEditor: ['19108'] } } as any);
    await rockSyncGrowRunsheets();
    mockCreate.mockClear();
    expect(await rockSyncGrowRunsheets()).toEqual({ success: true, created: 0 });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('uses Redis SET NX when Redis is enabled', async () => {
    mockRedisEnabled.mockReturnValue(true);
    jest.mocked(redisCommand).mockResolvedValue(null as any);
    mockSession.mockResolvedValue({ rolesMap: { growEditor: ['19108'] } } as any);
    expect(await rockSyncGrowRunsheets()).toEqual({ success: true, created: 0 });
    expect(redisCommand).toHaveBeenCalledWith(['SET', `${REDIS_KEY_PREFIX}runsheet:grow-sync`, expect.any(String), 'NX', 'EX', 600], { undo: expect.arrayContaining(['EVAL']) });
  });
});

describe('rockSyncGrowRunsheets for a caller in the read lane', () => {
  it('refuses before taking the sync lock or reading schedules, and a later sync still creates the missing runsheet', async () => {
    mockSession.mockResolvedValue({ rolesMap: { growEditor: ['19108'] } } as any);
    mockRedisEnabled.mockReturnValue(true);

    const refused = await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () => rockSyncGrowRunsheets());

    expect(refused).toEqual({ success: false, created: 0, error: 'Rock writes are not available on this path.' });
    expect(redisCommand).not.toHaveBeenCalled();
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();

    mockRedisEnabled.mockReturnValue(false);
    expect(await rockSyncGrowRunsheets()).toEqual({ success: true, created: 1 });
  });

  it('answers a refusal raised while creating a title with its own message', async () => {
    mockSession.mockResolvedValue({ rolesMap: { growEditor: ['19108'] } } as any);
    mockCreate.mockRejectedValueOnce(new CallerRefused('Rock writes are not available on this path.'));

    const res = await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () => rockSyncGrowRunsheets(), { writes: true });

    expect(res).toEqual({ success: false, created: 0, error: 'Rock writes are not available on this path.' });
  });
});
