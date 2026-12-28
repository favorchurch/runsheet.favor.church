import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockDuplicateServiceRunsheet } from '@/server-actions/rockDuplicateServiceRunsheet';

jest.mock('server-only', () => ({}));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn(), rockPatch: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockGetRosterAssignments', () => ({ rockGetRosterAssignments: jest.fn().mockResolvedValue(undefined) }));

const TITLE = 'MNL Crowne // October 4, 2026 // 10AM';

describe('rockDuplicateServiceRunsheet channel identity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);
    jest.mocked(rockPost).mockResolvedValue(200);
    jest.mocked(rockBulkSaveRunsheetItems).mockResolvedValue({ success: true } as any);
    jest.mocked(rockGetRunsheetDetails).mockResolvedValue({ success: false } as any);
  });

  it('sends no Guid, ForeignGuid or ForeignId and never patches the channel', async () => {
    const res = await rockDuplicateServiceRunsheet(TITLE, 13, undefined, [{ id: 1, title: 'Welcome', order: 1 } as any], undefined, 'Main Hall');

    expect(res.success).toBe(true);
    expect(rockPost).toHaveBeenCalledTimes(1);
    const [url, body] = jest.mocked(rockPost).mock.calls[0];
    expect(url).toBe('/ContentChannels');
    for (const key of ['Guid', 'ForeignGuid', 'ForeignId', 'Description']) expect(body).not.toHaveProperty(key);
    expect(rockPatch).not.toHaveBeenCalled();
  });
});

describe('rockDuplicateServiceRunsheet for a caller in the read lane', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);
  });

  it('refuses before the channel is made, with the refusal message and no copy', async () => {
    const res = await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () =>
      rockDuplicateServiceRunsheet(TITLE, 13, undefined, [{ id: 1, title: 'Welcome', order: 1 } as any], undefined, 'Main Hall'),
    );

    expect(res).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    expect(rockPost).not.toHaveBeenCalled();
    expect(rockBulkSaveRunsheetItems).not.toHaveBeenCalled();
  });
});
