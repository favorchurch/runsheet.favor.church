import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import {
  editorSession,
  fakeRock,
  MNL_CHANNEL,
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { saveField } from '@/server-actions/v3/plan/saveField';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () =>
  jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock,
);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  seedRunsheets();
  unconfigureStore();
});

afterEach(() => {
  process.env = { ...originalEnv };
});

/** What the workspace sends for a field edit (ConnectedWorkspace's save transport). */
const forcedEdit = () =>
  saveField(
    prepareSaveFieldInput({ columns: [] }, { channelId: MNL_CHANNEL, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Forced</p>' }),
  );

/*
 * C14: read-first and the hidden controls are presentation. Whoever forces an edit past the UI (a
 * crafted request, a forced URL or state) meets the server's own save authorization, which revision 6
 * leaves exactly as it was.
 */
describe('a forced edit against the server', () => {
  it('is refused for a volunteer or view-only person, and nothing is written', async () => {
    mockSession.mockResolvedValue(viewerSession());
    const result = await forcedEdit();
    expect(result).toEqual({ status: 'failed', reason: 'unauthorized', error: 'Unauthorized: Only runsheet editors can perform this action.' });
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
  });

  it('is refused for an editor of another campus, and nothing is written', async () => {
    mockSession.mockResolvedValue(editorSession('BNE'));
    const result = await forcedEdit();
    expect(result.status).toBe('failed');
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('is saved for the runsheet editor as before: read-first is not a server rule', async () => {
    mockSession.mockResolvedValue(editorSession('MNL'));
    const result = await forcedEdit();
    expect(result).toMatchObject({ status: 'saved', itemId: 1, field: 'AUDIO' });
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Forced</p>');
  });
});
