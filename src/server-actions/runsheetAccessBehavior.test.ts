import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockCreateServiceRunsheet } from './rockCreateServiceRunsheet';
import { rockDeleteServiceRunsheet } from './rockDeleteServiceRunsheet';
import { rockDuplicateServiceRunsheet } from './rockDuplicateServiceRunsheet';
import { rockBulkSaveRunsheetItems } from './rockBulkSaveRunsheetItems';
import { rockGetAvailableRunsheetChannels } from './rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetails } from './rockGetRunsheetDetails';
import { rockSearchSongs } from './rockSearchSongs';
import { getRockContentChannelOptions } from './getRockContentChannelOptions';
import { rockGetScheduleOptions } from './rockGetScheduleOptions';
import { searchRockPeople } from './searchRockPeople';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({
  getRockSession: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockDelete: jest.fn(),
  rockGet: jest.fn(),
  rockPatch: jest.fn(),
  rockPost: jest.fn(),
}));

const mockGetRockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);
const mockRockPost = jest.mocked(rockPost);
const mockRockPatch = jest.mocked(rockPatch);
const mockRockDelete = jest.mocked(rockDelete);

function session(campus: 'MNL' | 'BNE', editor: boolean) {
  return {
    rolesMap: editor ? { editor: ['7001'], viewer: ['7001'] } : { viewer: ['7001'] },
    access: { runsheetCampuses: [campus], runsheetEditCampuses: editor ? [campus] : [] },
  } as any;
}

function expectNoRockWrites() {
  expect(mockRockPost).not.toHaveBeenCalled();
  expect(mockRockPatch).not.toHaveBeenCalled();
  expect(mockRockDelete).not.toHaveBeenCalled();
}

describe('server-action access enforcement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRockPost.mockResolvedValue(123);
    mockRockPatch.mockResolvedValue(null);
    mockRockDelete.mockResolvedValue(null);
    mockRockGet.mockResolvedValue([]);
  });

  it.each([
    ['viewer', session('MNL', false), 'MNL Service'],
    ['cross-campus editor', session('MNL', true), 'BNE Service'],
  ])('create rejects a %s before any Rock write', async (_label, principal, title) => {
    mockGetRockSession.mockResolvedValue(principal);

    const result = await rockCreateServiceRunsheet(`${title} // August 16, 2026 // 10AM`, 13);

    expect(result.success).toBe(false);
    expectNoRockWrites();
  });

  it('create accepts an editor on the title campus', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation((async (url: string) =>
      url === '/ContentChannels/123' ? { Id: 123, Name: 'MNL // Runsheet Master Template', ContentChannelTypeId: 13 } : []) as any);

    const result = await rockCreateServiceRunsheet('MNL Service // August 16, 2026 // 10AM', 13);

    expect(result.success).toBe(true);
    expect(mockRockPost).toHaveBeenCalledWith(
      '/ContentChannels',
      expect.objectContaining({ ContentChannelTypeId: 13 }),
    );
  });

  it('create rejects a caller-supplied non-runsheet content channel type', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));

    const result = await rockCreateServiceRunsheet('MNL Service // August 16, 2026 // 10AM', 14);

    expect(result.success).toBe(false);
    expectNoRockWrites();
  });

  it.each([
    ['viewer', session('MNL', false), 'MNL Service'],
    ['cross-campus editor', session('MNL', true), 'BNE Service'],
  ])('duplicate rejects a %s before any Rock write', async (_label, principal, title) => {
    mockGetRockSession.mockResolvedValue(principal);

    const result = await rockDuplicateServiceRunsheet(`${title} // August 16, 2026 // 10AM`);

    expect(result.success).toBe(false);
    expectNoRockWrites();
  });

  it('duplicate accepts an editor on the title campus', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));

    const result = await rockDuplicateServiceRunsheet('MNL Service // August 16, 2026 // 10AM');

    expect(result.success).toBe(true);
    expect(mockRockPost).toHaveBeenCalledWith(
      '/ContentChannels',
      expect.objectContaining({ ContentChannelTypeId: 13 }),
    );
  });

  it('duplicate rejects a caller-supplied non-runsheet content channel type', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));

    const result = await rockDuplicateServiceRunsheet(
      'MNL Service // August 16, 2026 // 10AM',
      14,
    );

    expect(result.success).toBe(false);
    expectNoRockWrites();
  });

  it('rejects an ambiguous title even for an all-campus editor', async () => {
    mockGetRockSession.mockResolvedValue({
      rolesMap: { editor: ['global-editor'], viewer: ['global-editor'] },
      access: { runsheetCampuses: ['ALL'] },
    } as any);

    const createResult = await rockCreateServiceRunsheet('SEL Service (MNL Backup)', 13);
    const duplicateResult = await rockDuplicateServiceRunsheet('SEL Service (MNL Backup)');

    expect(createResult.success).toBe(false);
    expect(duplicateResult.success).toBe(false);
    expectNoRockWrites();
  });

  it('delete rejects a viewer before any Rock write', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockResolvedValue({ Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 });

    const result = await rockDeleteServiceRunsheet(42);

    expect(result.success).toBe(false);
    expectNoRockWrites();
  });

  it('delete of a cross-campus runsheet returns the missing-id shape and deletes nothing', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockResolvedValue({ Name: 'BNE Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 });

    const result = await rockDeleteServiceRunsheet(42);

    expect(result).toEqual({ success: true });
    expect(mockRockGet).toHaveBeenCalledTimes(1);
    expectNoRockWrites();
  });

  it('rejects bulk save for a same-campus non-runsheet channel type', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(async (url) => {
      if (url.startsWith('/ContentChannels/')) {
        return {
          Name: 'MNL Not a Runsheet // August 17, 2026 // 10AM',
          ContentChannelTypeId: 99,
          ItemsManuallyOrdered: true,
        };
      }
      if (url === '/ContentChannelItems') return [];
      return [];
    });

    const result = await rockBulkSaveRunsheetItems(42, [], []);

    mockRockGet.mockReset();
    mockRockGet.mockRejectedValue(new Error('Rock API error: 404 '));
    expect(result).toEqual(await rockBulkSaveRunsheetItems(42, [], []));
    expect(result.error).toMatch(/no longer exists/);
    expect(result.error).not.toMatch(/campus/i);
    expectNoRockWrites();
  });

  it('treats delete of a same-campus non-runsheet channel type as a missing id', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(async (url) =>
      url.startsWith('/ContentChannels/')
        ? { Name: 'MNL Not a Runsheet // August 17, 2026 // 10AM', ContentChannelTypeId: 99 }
        : [],
    );

    const result = await rockDeleteServiceRunsheet(42);

    expect(result).toEqual({ success: true });
    expect(mockRockGet).toHaveBeenCalledTimes(1);
    expectNoRockWrites();
  });

  it('delete accepts an editor on the channel campus', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(async (url) =>
      url.startsWith('/ContentChannels/')
        ? { Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 }
        : [],
    );

    const result = await rockDeleteServiceRunsheet(42);

    expect(result.success).toBe(true);
    expect(mockRockGet).toHaveBeenCalledWith(
      '/ContentChannelItems',
      { $filter: 'ContentChannelId eq 42', $select: 'Id' },
      true,
      { mustBeList: true },
    );
    expect(mockRockDelete).toHaveBeenCalledWith('/ContentChannels/42', undefined, [404]);
  });

  it('does not return upstream errors from duplicate', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockPost.mockRejectedValueOnce(new Error('Rock internal details'));

    const result = await rockDuplicateServiceRunsheet('MNL Service // August 16, 2026 // 10AM');

    expect(result).toEqual({ success: false, error: 'Failed to duplicate runsheet.' });
  });

  it('does not return upstream errors from delete', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet
      .mockResolvedValueOnce({ Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 })
      .mockRejectedValueOnce(new Error('Rock internal details'));

    const result = await rockDeleteServiceRunsheet(42);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/^Failed to delete runsheet\./);
    expect(result.error).not.toContain('Rock internal details');
  });

  it('treats delete of an already-deleted runsheet as success', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockRejectedValue(new Error('Rock API error: 404 '));

    const result = await rockDeleteServiceRunsheet(42);

    expect(result).toEqual({ success: true });
    expectNoRockWrites();
  });

  it('reports a deleted runsheet on save instead of a campus denial', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockRejectedValue(new Error('Rock API error: 404 '));

    const result = await rockBulkSaveRunsheetItems(42, [], []);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/no longer exists/);
    expectNoRockWrites();
  });

  it('retries a transient channel lookup failure once before judging access', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet
      .mockRejectedValueOnce(new Error('terminated'))
      .mockResolvedValueOnce({ Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 })
      .mockResolvedValue([]);

    const result = await rockDeleteServiceRunsheet(42);

    expect(result.success).toBe(true);
  });

  it('reports a persistent lookup failure as a retryable error, not a campus denial', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockRejectedValue(new Error('terminated'));

    const result = await rockBulkSaveRunsheetItems(42, [], []);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/try again/i);
    expect(result.error).not.toMatch(/campus/i);
    expectNoRockWrites();
  });

  it('rejects a forged string where delete expects a channel id', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));

    const result = await rockDeleteServiceRunsheet('42 MNL' as unknown as number);

    expect(result.success).toBe(false);
    expectNoRockWrites();
    expect(mockRockGet).not.toHaveBeenCalled();
  });

  it('rejects a forged string where runsheet details expects a channel id', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));

    const result = await rockGetRunsheetDetails('42 MNL' as unknown as number);

    expect(result).toEqual({ success: false, error: 'Invalid runsheet.' });
    expect(mockGetRockSession).not.toHaveBeenCalled();
    expect(mockRockGet).not.toHaveBeenCalled();
  });

  it('keeps viewer-level runsheet content reads available', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockResolvedValue([]);

    expect((await rockSearchSongs('')).success).toBe(true);
    expect((await getRockContentChannelOptions()).success).toBe(true);
    expect((await rockGetScheduleOptions()).success).toBe(true);
  });

  it('rejects viewer-level reads for a principal without runsheet access', async () => {
    mockGetRockSession.mockResolvedValue({ rolesMap: {}, access: { runsheetCampuses: [] } } as any);

    expect((await rockSearchSongs('')).success).toBe(false);
    expect((await getRockContentChannelOptions()).success).toBe(false);
    expect((await rockGetScheduleOptions()).success).toBe(false);
    expect((await rockGetAvailableRunsheetChannels()).success).toBe(false);
    expect((await rockGetRunsheetDetails(42)).success).toBe(false);
    expect(mockRockGet).not.toHaveBeenCalled();
  });

  it('blocks a direct link to a runsheet outside the viewer campus', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockImplementation(async (url) =>
      url === '/ContentChannels/42'
        ? { Id: 42, Name: 'BNE Service // August 17, 2026 // 10AM', ContentChannelTypeId: 13 }
        : [],
    );

    const result = await rockGetRunsheetDetails(42);

    expect(result).toEqual({ success: false, error: 'Runsheet not found.' });
    expect(mockRockGet).toHaveBeenCalledTimes(1);
  });

  it('answers a missing runsheet id (Rock 404) exactly like a cross-campus one', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockRejectedValue(new Error('Rock API error: 404 '));

    const result = await rockGetRunsheetDetails(42);

    expect(result).toEqual({ success: false, error: 'Runsheet not found.' });
  });

  it.each([
    ['details', () => rockGetRunsheetDetails(42)],
    ['edit gate', () => rockBulkSaveRunsheetItems(42, [], [])],
  ])('makes the same Rock calls for a Grow session on a missing id as on a cross-campus one (%s)', async (_label, call) => {
    mockGetRockSession.mockResolvedValue({
      rolesMap: { editor: ['7001'], viewer: ['7001'], growEditor: ['19108'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);
    const callsFor = async (channel: () => Promise<unknown>) => {
      mockRockGet.mockReset();
      mockRockGet.mockImplementation((async (url: string) => (url === '/ContentChannels/42' ? channel() : [])) as any);
      const result = await call();
      return { result, urls: mockRockGet.mock.calls.map(([url]) => url) };
    };

    const crossCampus = await callsFor(async () => ({ Id: 42, Name: 'BNE Service // August 17, 2026 // 10AM', ContentChannelTypeId: 13 }));
    const missing = await callsFor(async () => {
      throw new Error('Rock API error: 404 ');
    });

    expect(crossCampus).toEqual(missing);
    expect(missing.urls).toContain('/Schedules');
  });

  it('still reports a non-404 Rock failure on the channel read as a generic error', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockRejectedValue(new Error('Rock API error: 500 boom'));

    const result = await rockGetRunsheetDetails(42);

    expect(result).toEqual({ success: false, error: 'Failed to fetch runsheet details' });
  });

  it('gives a cross-campus editor on save the same denial as a missing id', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockResolvedValue({ Name: 'BNE Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 });
    const crossCampus = await rockBulkSaveRunsheetItems(42, [], []);

    mockRockGet.mockRejectedValue(new Error('Rock API error: 404 '));
    const missing = await rockBulkSaveRunsheetItems(42, [], []);

    expect(crossCampus).toEqual(missing);
    expect(crossCampus.error).toMatch(/no longer exists/);
    expect(crossCampus.error).not.toMatch(/BNE|campus/i);
    expectNoRockWrites();
  });

  it('keeps the campus denial on save for a caller who views but cannot edit the campus', async () => {
    mockGetRockSession.mockResolvedValue({
      rolesMap: { editor: ['7001'], viewer: ['7001'] },
      access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['MNL'] },
    } as any);
    mockRockGet.mockResolvedValue({ Name: 'BNE Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 });

    const result = await rockBulkSaveRunsheetItems(42, [], []);

    expect(result).toEqual({ success: false, error: 'You are not authorized for this runsheet campus.' });
    expectNoRockWrites();
  });

  it('does not treat a same-campus non-runsheet channel as a runsheet detail', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockResolvedValue({
      Id: 42,
      Name: 'MNL Not a Runsheet // August 17, 2026 // 10AM',
      ContentChannelTypeId: 99,
    });

    const result = await rockGetRunsheetDetails(42);

    expect(result).toEqual({ success: false, error: 'Runsheet not found.' });
    expect(mockRockGet).toHaveBeenCalledTimes(1);
  });

  it('filters the channel list to the viewer campus', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockResolvedValue([
      { Id: 1, Name: 'MNL Service // August 17, 2099 // 10AM' },
      { Id: 2, Name: 'BNE Service // August 17, 2099 // 10AM' },
    ]);

    const result = await rockGetAvailableRunsheetChannels();

    expect(result.success).toBe(true);
    expect(result.channels.map((channel) => channel.id)).toEqual([1]);
  });

  it('does not let viewers include archived runsheets', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockResolvedValue([
      { Id: 1, Name: 'MNL Service // January 1, 2020 // 10AM' },
      { Id: 2, Name: 'MNL Service // December 31, 2099 // 10AM' },
    ]);

    const result = await rockGetAvailableRunsheetChannels(true);

    expect(result.success).toBe(true);
    expect(result.channels.map((channel) => channel.id)).toEqual([2]);
  });

  it('shows viewers every authorized-campus channel without roster filtering', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    mockRockGet.mockResolvedValue([
      { Id: 1, Name: 'MNL Service // August 17, 2099 // 10AM' },
      { Id: 2, Name: 'MNL Service // August 18, 2099 // 5PM' },
    ]);

    const result = await rockGetAvailableRunsheetChannels();

    expect(result.success).toBe(true);
    expect(result.channels).toHaveLength(2);
    expect(mockRockGet.mock.calls.some(([url]) => url === '/Attendances')).toBe(false);
  });

  it('rejects person search for viewers while allowing it for editors', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', false));
    expect(await searchRockPeople('Al')).toEqual([]);
    expect(mockRockGet).not.toHaveBeenCalled();

    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockResolvedValue([]);
    expect(await searchRockPeople('Al')).toEqual([]);
    // A one-campus editor is searched by campus; /People/Search cannot be limited to one.
    expect(mockRockGet.mock.calls.map(([url]) => url)).toEqual(['/People', '/People']);
  });

  it('fails closed when the Rock session cannot be resolved for person search', async () => {
    mockGetRockSession.mockRejectedValue(new Error('session lookup failed'));
    mockRockGet.mockResolvedValue([{ Id: 1, FirstName: 'Alice', LastName: 'Leak', Email: 'alice@example.com' }]);

    expect(await searchRockPeople('Al')).toEqual([]);
    expect(mockRockGet).not.toHaveBeenCalled();
  });

  describe('Grow Course access', () => {
    const growSchedulesResponse = [
      { Id: 477, Name: 'MNL Grow - Bible Essentials', iCalendarContent: '', EffectiveEndDate: null },
    ];
    const channels = [
      { Id: 901, Name: 'MNL Grow - Bible Essentials // December 29, 2099 // 7PM' },
      { Id: 902, Name: 'MNL Grow - Bible Essentials // December 22, 2099 // 7PM' },
      { Id: 903, Name: 'MNL Crowne // December 27, 2099 // 3PM' },
    ];

    function routeRockGet() {
      mockRockGet.mockImplementation((async (url: string) => {
        if (url === '/Schedules') return growSchedulesResponse;
        if (url === '/ContentChannels') return channels;
        if (url === '/ContentChannels/903') return { Id: 903, Name: channels[2].Name, ContentChannelTypeId: 13 };
        if (url === '/ContentChannels/901') return { Id: 901, Name: channels[0].Name, ContentChannelTypeId: 13 };
        return [];
      }) as any);
    }

    it('lists only the rostered occurrence for a Grow viewer', async () => {
      routeRockGet();
      mockGetRockSession.mockResolvedValue({
        rolesMap: { growViewer: ['477:2099-12-29'] },
        contact: { campusId: 1 },
        access: { runsheetCampuses: [] },
      } as any);
      const res = await rockGetAvailableRunsheetChannels();
      expect(res.channels.map((c) => c.id)).toEqual([901]);
    });

    it('lets a Grow editor list every Grow runsheet but not Sunday ones', async () => {
      routeRockGet();
      mockGetRockSession.mockResolvedValue({
        rolesMap: { growEditor: ['19108'] },
        contact: { campusId: 1 },
        access: { runsheetCampuses: [] },
      } as any);
      const res = await rockGetAvailableRunsheetChannels();
      expect(res.channels.map((c) => c.id).sort()).toEqual([901, 902]);
    });

    it('denies a Grow editor writing to a Sunday runsheet', async () => {
      routeRockGet();
      mockGetRockSession.mockResolvedValue({
        rolesMap: { growEditor: ['19108'] },
        access: { runsheetCampuses: [] },
      } as any);
      // A Sunday runsheet is outside a Grow-only editor's view, so it reads as missing.
      const res = await rockDeleteServiceRunsheet(903);
      expect(res).toEqual({ success: true });
      expectNoRockWrites();
      expect(mockRockGet.mock.calls.filter(([url]) => url === '/ContentChannelItems')).toEqual([]);
    });
  });

  describe('rostered-only access', () => {
    const channels = [
      { Id: 931, Name: 'MNL Crowne // December 26, 2099 // 3PM' },
      { Id: 932, Name: 'MNL Crowne // December 26, 2099 // 5PM' },
      { Id: 933, Name: 'MNL Grow - Build x FDNA // December 26, 2099 // 3PM' },
    ];

    function routeRockGet() {
      mockRockGet.mockImplementation((async (url: string) => {
        if (url === '/ContentChannels') return channels;
        const byId = channels.find((c) => url === `/ContentChannels/${c.Id}`);
        if (byId) return { ...byId, ContentChannelTypeId: 13 };
        return [];
      }) as any);
    }

    const rostered = {
      rolesMap: { rosteredViewer: ['MNL:2099-12-26:15:00:00'] },
      contact: { campusId: 1 },
      access: { runsheetCampuses: [] },
    } as any;

    it('lists only the rostered service', async () => {
      routeRockGet();
      mockGetRockSession.mockResolvedValue(rostered);
      const res = await rockGetAvailableRunsheetChannels();
      expect(res.channels.map((c) => c.id)).toEqual([931]);
    });

    it('opens the rostered runsheet and refuses the next service', async () => {
      routeRockGet();
      mockGetRockSession.mockResolvedValue(rostered);
      expect((await rockGetRunsheetDetails(932)).success).toBe(false);
    });

    it('refuses edits from a rostered volunteer', async () => {
      routeRockGet();
      mockGetRockSession.mockResolvedValue(rostered);
      const res = await rockDeleteServiceRunsheet(931);
      expect(res.success).toBe(false);
      expectNoRockWrites();
    });

    it('refuses edits from an Events Team viewer', async () => {
      routeRockGet();
      mockGetRockSession.mockResolvedValue({ rolesMap: { viewer: ['19109'] }, access: { runsheetCampuses: ['MNL'] } } as any);
      const res = await rockDeleteServiceRunsheet(931);
      expect(res.success).toBe(false);
      expectNoRockWrites();
    });
  });

  describe('Global title create gate', () => {
    it('accepts a Global title from any campus editor', async () => {
      mockGetRockSession.mockResolvedValue(session('BNE', true));

      const result = await rockCreateServiceRunsheet('Global Prayer Night // August 16, 2026 // 6PM', 13);

      expect(result.success).toBe(true);
      expect(mockRockPost).toHaveBeenCalledWith(
        '/ContentChannels',
        expect.objectContaining({
          Name: 'Global Prayer Night // August 16, 2026 // 6PM',
          ContentChannelTypeId: 13,
        }),
      );
    });

    it('rejects a Global title from a viewer before any Rock write', async () => {
      mockGetRockSession.mockResolvedValue(session('MNL', false));

      const result = await rockCreateServiceRunsheet('Global Prayer Night // August 16, 2026 // 6PM', 13);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Unauthorized: Only runsheet editors can perform this action.');
      expectNoRockWrites();
    });

    it('still rejects an unlabeled campusless non-Global title even from an ALL editor', async () => {
      mockGetRockSession.mockResolvedValue({
        rolesMap: { editor: ['2'], viewer: ['2'] },
        access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] },
      } as any);

      const result = await rockCreateServiceRunsheet('Prayer Night // August 16, 2026 // 6PM', 13);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Runsheet titles must contain exactly one campus marker.');
      expectNoRockWrites();
    });
  });
});
