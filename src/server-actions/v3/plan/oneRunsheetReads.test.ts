import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { readPrepStart, savePrepStart } from '@/server-actions/v3/prep/prepStart';
import { restoreActivity } from './activities';
import { readChannelInfo, withSectionSummaries } from './sectionSummaries';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import { BNE_CHANNEL, editorSession, fakeRock, MNL_CHANNEL, seedRunsheets, unconfigureStore } from './__fixtures__/fakeRock';

/* Issue 609: reads of one runsheet compare the Id in Rock's answer with the one asked for. */

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('./__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/internal/redisClient', () => jest.requireActual<any>('./__fixtures__/fakeRedis').fakeRedisClient);
jest.mock('@/server-actions/internal/rockFetch', () => {
  const { rockFetchMock } = jest.requireActual<any>('./__fixtures__/fakeRock');
  return { ...rockFetchMock, rockGet: jest.fn() };
});

const PATH = `/ContentChannels/${MNL_CHANNEL}`;
type Answer = (right: Record<string, unknown>) => unknown;
const ANOTHER: Answer = () => ({ ...fakeRock.channels.get(BNE_CHANNEL) });
const NO_ID: Answer = ({ Id: _id, ...rest }) => rest;
const EMPTY: Answer = () => null;
const MISSING: Answer = () => {
  throw new Error('Rock API error: 404 Not Found');
};

/** Rock as it is, but the nth read of the runsheet gets `answer`. A read of chosen fields gets only those. */
function answerRead(nth: number, answer: Answer) {
  let turn = 0;
  jest.mocked(rockGet).mockImplementation((async (url: string, params?: Record<string, any>) => {
    const right = await fakeRock.get(url, params);
    if (url !== PATH) return right;
    const body = ++turn === nth ? answer(right) : right;
    const fields = params?.$select?.split(',');
    return body && fields ? Object.fromEntries(Object.entries(body).filter(([key]) => fields.includes(key))) : body;
  }) as never);
}

beforeEach(() => {
  fakeDataCache.reset();
  seedRunsheets();
  unconfigureStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

// The first read of each belongs to the edit check; the second is the one under test.
describe('the read before a save', () => {
  const row = { id: 1, title: 'Welcome', order: 1, duration: 5, attributeValues: { AUDIO: '<p>New</p>' }, changedKeys: ['AUDIO'] };
  const save = () => rockBulkSaveRunsheetItems(MNL_CHANNEL, [row], []);

  it('fails on another runsheet like on a failed request, and writes nothing', async () => {
    answerRead(2, () => {
      throw new Error('Rock API error: 500');
    });
    const failed = await save();
    answerRead(2, ANOTHER);
    const result = await save();
    expect(result.success).toBe(false);
    expect(Object.keys(result)).toEqual(Object.keys(failed));
    expect(fakeRock.writes).toEqual([]);
  });

  it('saves on an answer without an Id', async () => {
    answerRead(2, NO_ID);
    expect(await save()).toMatchObject({ success: true });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>New</p>');
  });

  it.each([['an empty answer', EMPTY], ['a 404', MISSING]])('still fails on %s', async (_label, answer) => {
    answerRead(2, answer);
    expect(await save()).toMatchObject({ success: false });
    expect(fakeRock.writes).toEqual([]);
  });
});

describe('the read before a new activity', () => {
  const snapshot = { title: '<p>New</p>', durationMinutes: 5, songItemId: null, attributeValues: {}, afterItemId: null, position: 0 };
  const add = () => restoreActivity({ channelId: MNL_CHANNEL, snapshot, requestKey: 'made-up-request' });

  it.each([['another runsheet', ANOTHER], ['an empty answer', EMPTY], ['a 404', MISSING]])('fails on %s and writes nothing', async (_label, answer) => {
    answerRead(2, answer);
    expect(await add()).toMatchObject({ status: 'failed', reason: 'rock-error' });
    expect(fakeRock.writes).toEqual([]);
    expect(fakeRock.channelItems(MNL_CHANNEL)).toHaveLength(3);
  });

  it('adds it on an answer without an Id', async () => {
    answerRead(2, NO_ID);
    expect(await add()).toMatchObject({ status: 'saved' });
    expect(fakeRock.channelItems(MNL_CHANNEL)).toHaveLength(4);
  });
});

describe('the prep start', () => {
  it('is not read from another runsheet', async () => {
    answerRead(2, ANOTHER);
    expect(await readPrepStart(MNL_CHANNEL)).toEqual({ status: 'failed', reason: 'rock-error', error: 'Could not read the prep start.' });
    answerRead(2, NO_ID);
    expect(await readPrepStart(MNL_CHANNEL)).toMatchObject({ status: 'ready' });
  });

  it('is not saved after an answer for another runsheet', async () => {
    answerRead(2, ANOTHER);
    expect(await savePrepStart({ channelId: MNL_CHANNEL, baseValue: null, start: '07:30' })).toMatchObject({ status: 'failed', reason: 'rock-error' });
    expect(fakeRock.writes).toEqual([]);
  });
});

describe('the start that section times count from', () => {
  it('is not taken from another runsheet', async () => {
    answerRead(1, ANOTHER);
    await expect(readChannelInfo(MNL_CHANNEL)).rejects.toThrow(`Invalid Rock response: ${PATH}`);
    answerRead(1, NO_ID);
    expect(await readChannelInfo(MNL_CHANNEL)).toMatchObject({ typeId: 13 });
    answerRead(1, EMPTY);
    expect(await readChannelInfo(MNL_CHANNEL)).toBeNull();
  });

  it('leaves the words as after a failed read', async () => {
    const entries = [{ itemId: 1, itemLabel: 'Welcome', fieldKey: 'SECTION', beforeValue: null, afterValue: 'end:75' }] as never;
    answerRead(1, MISSING);
    const failed = await withSectionSummaries(MNL_CHANNEL, entries);
    answerRead(1, ANOTHER);
    expect(await withSectionSummaries(MNL_CHANNEL, entries)).toEqual(failed);
    answerRead(1, NO_ID);
    expect(await withSectionSummaries(MNL_CHANNEL, entries)).not.toEqual(failed);
  });
});
