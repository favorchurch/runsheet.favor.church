import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorSession, fakeRock, MNL_CHANNEL, seedRunsheets, unconfigureStore } from './v3/plan/__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

import { rockBulkSaveRunsheetItems } from './rockBulkSaveRunsheetItems';

beforeEach(() => {
  seedRunsheets();
  unconfigureStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

describe('bulk save optional lease guard', () => {
  it('preserves legacy results and writes when no guard is passed', async () => {
    const row = { id: 1, title: 'Welcome', order: 0, duration: 0, attributeValues: { AUDIO: '<p>New</p>' }, changedKeys: ['AUDIO'] };
    const legacy = await rockBulkSaveRunsheetItems(MNL_CHANNEL, [row], []);
    const writes = fakeRock.dataWrites();
    expect(legacy.success).toBe(true);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>New</p>');
    expect(writes).toHaveLength(1);
    seedRunsheets();
    const guarded = await rockBulkSaveRunsheetItems(MNL_CHANNEL, [row], [], undefined, undefined, undefined, undefined, async () => {});
    expect(guarded).toEqual(legacy);
    expect(fakeRock.dataWrites()).toEqual(writes);
  });
});
