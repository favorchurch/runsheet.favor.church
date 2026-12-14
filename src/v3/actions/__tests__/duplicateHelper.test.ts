jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockPost: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('@/server-actions/runsheetAuthorization', () => ({ assertRunsheetEditAccess: jest.fn().mockResolvedValue({ allowed: true }) }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockGetRosterAssignments', () => ({ rockGetRosterAssignments: jest.fn().mockResolvedValue({ success: true }) }));

import { rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockDuplicateServiceRunsheet } from '@/server-actions/rockDuplicateServiceRunsheet';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';

const mock = <T extends (...args: never[]) => unknown>(fn: T) => fn as unknown as jest.Mock;
const NAME = 'MNL Sunday Service // December 20, 2026 // 11AM';
const rows = [1, 2, 3].map((n) => ({ id: n, order: n, title: `Activity ${n}`, attributeValues: {} })) as never[];

describe('rockDuplicateServiceRunsheet item copy', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mock(rockPost).mockResolvedValue(2300);
    // The new channel is readable, as it is after any partial copy.
    mock(rockGetRunsheetDetails).mockResolvedValue({ success: true, data: { channelId: 2300, name: NAME, items: [] } });
  });

  it('succeeds with the new runsheet when every item saved', async () => {
    mock(rockBulkSaveRunsheetItems).mockResolvedValue({ success: true, results: [] });
    expect(await rockDuplicateServiceRunsheet(NAME, 13, undefined, rows)).toMatchObject({ success: true, id: 2300, data: { channelId: 2300 } });
  });

  it('reports a failed item save as a partial failure with the new id, even when the channel is readable', async () => {
    mock(rockBulkSaveRunsheetItems).mockResolvedValue({
      success: false,
      error: 'Some items failed to save',
      results: [{ clientId: 'a', ok: true }, { clientId: 'b', ok: false }, { clientId: 'c', ok: false }],
    });
    const result = await rockDuplicateServiceRunsheet(NAME, 13, undefined, rows);
    expect(result).toMatchObject({ success: false, partial: true, id: 2300, error: expect.stringContaining('1 of 3 activities copied') });
    expect(result.data).toBeUndefined();
    expect(rockGetRunsheetDetails).not.toHaveBeenCalled();
  });

  it('reports a save that throws or returns no results the same way', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mock(rockBulkSaveRunsheetItems).mockRejectedValueOnce(new Error('rock down'));
    expect(await rockDuplicateServiceRunsheet(NAME, 13, undefined, rows)).toMatchObject({ success: false, partial: true, id: 2300 });
    mock(rockBulkSaveRunsheetItems).mockResolvedValueOnce({ success: false, error: 'Failed to save changes to Rock' });
    const result = await rockDuplicateServiceRunsheet(NAME, 13, undefined, rows);
    expect(result).toMatchObject({ success: false, partial: true, id: 2300 });
    expect(result.error).not.toContain('activities copied.');
    jest.restoreAllMocks();
  });
});
