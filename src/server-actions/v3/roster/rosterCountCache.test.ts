/**
 * @jest-environment node
 */
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';
import { clearRosterCountsForTests, dropRosterCount, keepRosterCount, openRosterCount, ROSTER_COUNT_TTL_SECONDS } from './rosterCountCache';

jest.mock('server-only', () => ({}));
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(), redisCommand: jest.fn() }));

const mockEnabled = jest.mocked(isRedisEnabled);
const mockCommand = jest.mocked(redisCommand);
const KEPT = { count: 3, readAt: '2026-12-30T01:00:00.000Z' };
let redis: Map<string, string>;

beforeEach(() => {
  clearRosterCountsForTests();
  redis = new Map();
  mockCommand.mockReset().mockImplementation(async ([command, key, ...rest]) => {
    if (command === 'MGET') return [key, ...rest].map((k) => redis.get(String(k)) ?? null) as never;
    if (command === 'SETEX') redis.set(String(key), String(rest[1]));
    if (command === 'INCR') redis.set(String(key), String(Number(redis.get(String(key)) ?? 0) + 1));
    return null;
  });
});

describe.each([['Redis', true], ['memory', false]])('the kept Roster number, in %s', (_where, enabled) => {
  beforeEach(() => mockEnabled.mockReturnValue(enabled));

  it('is given back to its own person only', async () => {
    const { version, kept } = await openRosterCount(1);
    expect(kept).toBeNull();
    await keepRosterCount(1, version, KEPT);
    await expect(openRosterCount(1)).resolves.toMatchObject({ kept: KEPT });
    await expect(openRosterCount(2)).resolves.toMatchObject({ kept: null });
  });

  it('is gone after an answer, also when a read from before the answer keeps its number late', async () => {
    const { version } = await openRosterCount(1);
    await keepRosterCount(1, version, KEPT);
    await dropRosterCount(1);
    await expect(openRosterCount(1)).resolves.toMatchObject({ kept: null });
    await keepRosterCount(1, version, KEPT);
    await expect(openRosterCount(1)).resolves.toMatchObject({ kept: null });
  });
});

it('expires in Redis, and does without it when Redis does not answer', async () => {
  mockEnabled.mockReturnValue(true);
  await keepRosterCount(1, '0', KEPT);
  expect(mockCommand).toHaveBeenCalledWith(['SETEX', expect.any(String), ROSTER_COUNT_TTL_SECONDS, expect.any(String)]);
  mockCommand.mockReset().mockResolvedValue(null);
  const slot = await openRosterCount(1);
  expect(slot).toEqual({ version: null, kept: null });
  await keepRosterCount(1, slot.version, KEPT);
  expect(mockCommand).toHaveBeenCalledTimes(1);
});
