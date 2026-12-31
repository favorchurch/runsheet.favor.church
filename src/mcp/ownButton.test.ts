import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_ID_CLAIM, ROCK_PERSON_IDS_CLAIM } from '@/auth0-hooks/server/claims';
import * as redisClient from '@/server-actions/internal/redisClient';
import { ownButtonOpen } from './ownButton';
import { PEOPLE } from './testPeople';
import { redisSuite } from './testRedis';

const signedIn: { user: Record<string, unknown> | null } = { user: null };
const getRockSessionMock = jest.fn(async () => {
  if (!signedIn.user) throw new Error('FORBIDDEN');
  const id = Number(signedIn.user[ROCK_PERSON_ID_CLAIM]);
  const ids = (signedIn.user[ROCK_PERSON_IDS_CLAIM] as number[] | undefined) ?? [id];
  return {
    contact: { id, firstName: 'Test', lastName: 'Person', nickName: '', fullName: 'Test Person', email: 'test@example.test', campusId: 1 },
    rolesMap: {},
    access: {
      campusIds: [1],
      runsheetCampuses: ['MNL'],
      runsheetEditCampuses: [],
      connectLeaderGroupIds: [],
      regionalLeaderSections: [],
      clusterHeadSections: [],
      departmentHeadSections: [],
    },
    personId: id,
    personIds: ids,
  };
});
const getServerSessionMock = jest.fn(async () => (signedIn.user ? { user: signedIn.user } : null));

jest.mock('redis', () => jest.requireActual<typeof import('./testRedis')>('./testRedis').keepingClients(jest.requireActual<typeof import('redis')>('redis')));
jest.mock('next/headers', () => ({ headers: async () => new Headers() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: () => getRockSessionMock() }));
jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: () => getServerSessionMock() }));
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  get REDIS_URL() {
    return process.env.TEST_REDIS_URL ?? '';
  },
}));

const ORIGIN = 'https://runsheet.example.test';
const SETTINGS = ['APP_MCP', 'APP_MCP_STEPS', 'APP_MCP_TESTERS', 'AUTH0_BASE_URL'] as const;

const personSession = (personId: number, personIds: number[] = [personId]): Record<string, unknown> => ({
  sub: `auth0|made-up-${personId}`,
  email: 'test@example.test',
  email_verified: true,
  [ROCK_PERSON_ID_CLAIM]: personId,
  [ROCK_PERSON_FOUND_CLAIM]: true,
  [ROCK_PERSON_IDS_CLAIM]: personIds,
});

const LISTED = PEOPLE['campus-editor'];
const UNLISTED = PEOPLE['campus-viewer'];

beforeEach(() => {
  process.env.AUTH0_BASE_URL = ORIGIN;
  signedIn.user = personSession(LISTED.id);
  getRockSessionMock.mockClear();
  getServerSessionMock.mockClear();
});

afterEach(() => {
  for (const name of SETTINGS) delete process.env[name];
  jest.restoreAllMocks();
});

describe('ownButtonOpen when APP_MCP is shut', () => {
  it.each([undefined, '', 'off'])('returns false immediately for APP_MCP=%j without Redis or browserPerson', async (value) => {
    if (value !== undefined) process.env.APP_MCP = value;
    process.env.APP_MCP_STEPS = '1';
    const redisSpy = jest.spyOn(redisClient, 'redisCommand').mockRejectedValue(new Error('Redis must not be called'));

    await expect(ownButtonOpen()).resolves.toBe(false);
    expect(redisSpy).not.toHaveBeenCalled();
    expect(getRockSessionMock).not.toHaveBeenCalled();
    expect(getServerSessionMock).not.toHaveBeenCalled();
  });
});

redisSuite('ownButtonOpen with Redis', (stop) => {
  it('returns false when no person is signed in, without asking Redis', async () => {
    process.env.APP_MCP = 'on';
    process.env.APP_MCP_STEPS = '1';
    signedIn.user = null;
    const redisSpy = jest.spyOn(redisClient, 'redisCommand');

    await expect(ownButtonOpen()).resolves.toBe(false);
    expect(redisSpy).not.toHaveBeenCalled();
  });

  it('returns false when APP_MCP is on and no step is open', async () => {
    process.env.APP_MCP = 'on';
    delete process.env.APP_MCP_STEPS;

    await expect(ownButtonOpen()).resolves.toBe(false);
  });

  it('returns true when APP_MCP is on and a step is open', async () => {
    process.env.APP_MCP = 'on';
    process.env.APP_MCP_STEPS = '1';

    await expect(ownButtonOpen()).resolves.toBe(true);
  });

  it('admits a listed tester and excludes an unlisted person when APP_MCP is testers', async () => {
    process.env.APP_MCP = 'testers';
    process.env.APP_MCP_STEPS = '1';
    process.env.APP_MCP_TESTERS = String(LISTED.id);

    signedIn.user = personSession(LISTED.id);
    await expect(ownButtonOpen()).resolves.toBe(true);

    signedIn.user = personSession(UNLISTED.id);
    await expect(ownButtonOpen()).resolves.toBe(false);
  });

  it('returns false without throwing when AUTH0_BASE_URL is invalid', async () => {
    process.env.APP_MCP = 'on';
    process.env.APP_MCP_STEPS = '1';
    delete process.env.AUTH0_BASE_URL;

    await expect(ownButtonOpen()).resolves.toBe(false);
  });

  it('returns false without throwing when Redis stalls past the timeout', async () => {
    process.env.APP_MCP = 'on';
    process.env.APP_MCP_STEPS = '1';
    jest.spyOn(redisClient, 'isRedisEnabled').mockReturnValue(true);
    jest.spyOn(redisClient, 'redisCommand').mockReturnValue(new Promise(() => undefined));

    await expect(ownButtonOpen()).resolves.toBe(false);
  });

  it('returns false without throwing when Redis is down', async () => {
    process.env.APP_MCP = 'on';
    process.env.APP_MCP_STEPS = '1';
    await stop();

    await expect(ownButtonOpen()).resolves.toBe(false);
  });
});
