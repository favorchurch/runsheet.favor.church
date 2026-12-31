import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockEnsureRunsheetTemplate } from '@/server-actions/rockEnsureRunsheetTemplate';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { DEFAULT_RUNSHEET_TEMPLATE } from '@/constants/defaultRunsheetTemplate';
import { globalEditor, growEditor } from '@/lib/v3/services/testSessions';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import type { RunsheetItemRow } from '@/types/Runsheet';

jest.mock('server-only', () => ({}));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn(), rockPatch: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('@/server-actions/rockEnsureRunsheetTemplate', () => ({ rockEnsureRunsheetTemplate: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockGetRosterAssignments', () => ({
  rockGetRosterAssignments: jest.fn().mockResolvedValue({
    success: true,
    rockManaged: true,
    linked: true,
    scheduleId: 10,
    isoDate: '2026-10-04',
    roles: [],
  }),
}));

const mockEnsure = jest.mocked(rockEnsureRunsheetTemplate);
const mockDetails = jest.mocked(rockGetRunsheetDetails);
const mockSave = jest.mocked(rockBulkSaveRunsheetItems);
const mockGet = jest.mocked(rockGet);
const mockPost = jest.mocked(rockPost);
const mockPatch = jest.mocked(rockPatch);

const TITLE = 'MNL Crowne // October 4, 2026 // 10AM';

function savedItems(): RunsheetItemRow[] {
  return mockSave.mock.calls[0][1] as RunsheetItemRow[];
}

describe('rockCreateServiceRunsheet template population', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);
    jest.mocked(rockPost).mockResolvedValue(200);
  });

  it("copies the campus template's rows and blanks their sibling keys", async () => {
    mockEnsure.mockResolvedValue({ success: true, id: 7 });
    mockDetails.mockResolvedValue({
      success: true,
      data: {
        items: [
          { id: 1, title: 'Welcome', order: 1, duration: 5, attributeValues: { SIBLINGKEY: 'abc', NOTES: 'hi' } },
          { id: 2, title: 'Favor News', order: 2, duration: 3, attributeValues: { SIBLINGKEY: 'def' } },
        ],
      },
    } as any);

    const res = await rockCreateServiceRunsheet(TITLE, 13);

    expect(res.success).toBe(true);
    expect(mockEnsure).toHaveBeenCalledWith('MNL');
    const items = savedItems();
    expect(items.map((i) => i.title)).toEqual(['Welcome', 'Favor News']);
    expect(items.every((i) => i.isNew && typeof i.id === 'string')).toBe(true);
    expect(items.map((i) => i.attributeValues?.SIBLINGKEY)).toEqual(['', '']);
    expect(items[0].attributeValues?.NOTES).toBe('hi');
    expect(items.map((i) => i.order)).toEqual([1, 2]);
  });

  const UNREADABLE: Array<[string, () => void]> = [
    ['ensure fails', () => mockEnsure.mockResolvedValue({ success: false, error: 'nope' })],
    ['load fails', () => {
      mockEnsure.mockResolvedValue({ success: true, id: 7 });
      mockDetails.mockResolvedValue({ success: false } as any);
    }],
    ['ensure throws', () => mockEnsure.mockRejectedValue(new Error('boom'))],
  ];

  it.each(UNREADABLE)('creates nothing and says so when %s', async (_label, arrange) => {
    arrange();

    const res = await rockCreateServiceRunsheet(TITLE, 13);

    expect(res).toEqual({ success: false, error: 'The campus template could not be read, so no runsheet was created. Please try again.' });
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it.each(UNREADABLE)('uses the built-in activities when the template is optional and %s', async (_label, arrange) => {
    arrange();

    const res = await rockCreateServiceRunsheet(TITLE, 13, undefined, { templateOptional: true });

    expect(res.success).toBe(true);
    expect(savedItems()).toHaveLength(DEFAULT_RUNSHEET_TEMPLATE.length);
  });

  it('uses the built-in activities when the template is empty', async () => {
    mockEnsure.mockResolvedValue({ success: true, id: 7 });
    mockDetails.mockResolvedValue({ success: true, data: { items: [] } } as any);

    const res = await rockCreateServiceRunsheet(TITLE, 13);

    expect(res.success).toBe(true);
    expect(savedItems()).toHaveLength(DEFAULT_RUNSHEET_TEMPLATE.length);
  });

  it.each([
    ['a Global title', 'Global Prayer Night // October 4, 2026 // 6PM', globalEditor],
    ['a Grow editor, who has no campus template', 'MNL Grow - Basics // October 3, 2026 // 2PM', growEditor],
  ])('uses the built-in activities, without looking for a template, for %s', async (_label, title, session) => {
    jest.mocked(getRockSession).mockResolvedValue(session as any);
    jest.mocked(fetchGrowSchedules).mockResolvedValue([{ id: 477, name: 'MNL Grow - Basics', iCalendarContent: '', effectiveEndDate: null }]);
    mockEnsure.mockResolvedValue({ success: false, error: 'You are not authorized for this runsheet campus.' });

    const res = await rockCreateServiceRunsheet(title, 13);

    expect(res.success).toBe(true);
    expect(mockEnsure).not.toHaveBeenCalled();
    expect(savedItems()).toHaveLength(DEFAULT_RUNSHEET_TEMPLATE.length);
  });
});

describe('rockCreateServiceRunsheet skipIfExists option', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);
    mockPost.mockResolvedValue(200);
    mockEnsure.mockResolvedValue({ success: true, id: 7 });
    mockDetails.mockResolvedValue({ success: true, data: { items: [] } } as any);
  });

  it('skips creation and returns skipped: true and existing id when channel with same name already exists', async () => {
    mockGet.mockResolvedValue([{ Id: 42 }]);

    const res = await rockCreateServiceRunsheet(TITLE, 13, undefined, { skipIfExists: true });

    expect(res).toEqual({ success: true, id: 42, skipped: true });
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockGet).toHaveBeenCalledWith(
      '/ContentChannels',
      expect.objectContaining({ $filter: `ContentChannelTypeId eq 13 and Name eq '${TITLE}'` }),
      true,
      { mustBeList: true },
    );
  });

  it('creates normally when skipIfExists is true but no channel matches', async () => {
    mockGet.mockResolvedValue([]);

    const res = await rockCreateServiceRunsheet(TITLE, 13, undefined, { skipIfExists: true });

    expect(res.success).toBe(true);
    expect(res.skipped).toBeUndefined();
    expect(mockPost).toHaveBeenCalledWith('/ContentChannels', expect.objectContaining({ Name: TITLE }));
  });

  it('sends no Guid, ForeignGuid or ForeignId and never patches the channel on the regular create path', async () => {
    mockGet.mockResolvedValue([]);

    await rockCreateServiceRunsheet(TITLE, 13);
    await rockCreateServiceRunsheet(TITLE, 13, undefined, { skipIfExists: true });

    expect(mockPost).toHaveBeenCalledTimes(2);
    for (const [url, body] of mockPost.mock.calls) {
      expect(url).toBe('/ContentChannels');
      for (const key of ['Guid', 'ForeignGuid', 'ForeignId', 'Description']) expect(body).not.toHaveProperty(key);
    }
    expect(mockPatch).not.toHaveBeenCalled();
  });

  it('does not make a lookup GET when options are not provided or skipIfExists is false', async () => {
    const resNoOptions = await rockCreateServiceRunsheet(TITLE, 13);
    expect(resNoOptions.success).toBe(true);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockPost).toHaveBeenCalledTimes(1);

    mockPost.mockClear();
    const resFalse = await rockCreateServiceRunsheet(TITLE, 13, undefined, { skipIfExists: false });
    expect(resFalse.success).toBe(true);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it("escapes apostrophes in the title using OData '' doubling during lookup", async () => {
    const titleWithApostrophe = "MNL Crowne // Father's Day // 10AM";
    mockGet.mockResolvedValue([{ Id: 55 }]);

    const res = await rockCreateServiceRunsheet(titleWithApostrophe, 13, undefined, { skipIfExists: true });

    expect(res).toEqual({ success: true, id: 55, skipped: true });
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockGet).toHaveBeenCalledWith(
      '/ContentChannels',
      expect.objectContaining({
        $filter: "ContentChannelTypeId eq 13 and Name eq 'MNL Crowne // Father''s Day // 10AM'",
      }),
      true,
      { mustBeList: true },
    );
  });

  it('rejects an unauthorized title before any Rock call, even with skipIfExists', async () => {
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['BNE'], runsheetEditCampuses: ['BNE'] },
    } as any);

    const res = await rockCreateServiceRunsheet(TITLE, 13, undefined, { skipIfExists: true });

    expect(res.success).toBe(false);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe('rockCreateServiceRunsheet for a caller in the read lane', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);
  });

  it('refuses before it looks for an existing runsheet it would skip, and makes nothing', async () => {
    mockGet.mockResolvedValue([{ Id: 9 }]);

    const res = await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () =>
      rockCreateServiceRunsheet(TITLE, 13, undefined, { skipIfExists: true }),
    );

    expect(res).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    expect(mockGet.mock.calls.filter(([url]) => url === '/ContentChannels')).toEqual([]);
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
  });
});
