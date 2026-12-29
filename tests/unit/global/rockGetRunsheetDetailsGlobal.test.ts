import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { globalRunsheetGuid } from '@/lib/v3/global/identity';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({
  fetchGrowSchedules: jest.fn(async () => []),
}));

const mockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);

const GUID_DEC20 = globalRunsheetGuid(801, '2026-12-20');
const GUID_DEC27 = globalRunsheetGuid(801, '2026-12-27');

function makeGlobalRosteredSession(overrides: Record<string, unknown> = {}) {
  return {
    personId: 501,
    contact: { id: 501, fullName: 'Vol Global', email: 'vol@favor.church', campusId: 1 },
    rolesMap: { rosteredViewer: ['global:801:2026-12-20'] },
    access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] },
    ...overrides,
  } as never;
}

describe('rockGetRunsheetDetails Global direct-load access (defect 197857)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/ContentChannels/500') {
        return {
          Id: 500,
          Name: 'Global Prayer Night // December 20, 2026 // 6PM',
          Guid: GUID_DEC20,
          ContentChannelTypeId: 13,
        };
      }
      if (path === '/ContentChannels/501') {
        return {
          Id: 501,
          Name: 'Global Prayer Night // December 27, 2026 // 6PM',
          Guid: GUID_DEC27,
          ContentChannelTypeId: 13,
        };
      }
      if (path === '/ContentChannels/502') {
        return {
          Id: 502,
          Name: 'Global Prayer Night // December 20, 2026 // 6PM',
          Guid: '11111111-1111-4111-8111-111111111111', // random Rock Guid
          ContentChannelTypeId: 13,
        };
      }
      if (path === '/ContentChannels/600') {
        return {
          Id: 600,
          Name: 'MNL Crowne // December 20, 2026 // 6PM',
          Guid: '22222222-2222-4222-8222-222222222222',
          ContentChannelTypeId: 13,
        };
      }
      if (path === '/Categories') {
        return [
          { Id: 171, ParentCategoryId: null },
          { Id: 644, ParentCategoryId: 171 },
        ];
      }
      if (path === '/Schedules') {
        return [{ Id: 801, Name: 'Global Prayer Night', CategoryId: 644, IsActive: true, iCalendarContent: '' }];
      }
      return [];
    }) as never);
  });

  it('allows a Global-rostered volunteer to load their exact Global runsheet via deterministic Guid', async () => {
    mockSession.mockResolvedValue(makeGlobalRosteredSession());

    const res = await rockGetRunsheetDetails(500);
    expect(res.success).toBe(true);
    expect(res.data?.name).toBe('Global Prayer Night // December 20, 2026 // 6PM');
  });

  it('allows a Global-rostered volunteer via title fallback when the Global channel has a random Rock Guid', async () => {
    mockSession.mockResolvedValue(makeGlobalRosteredSession());

    const res = await rockGetRunsheetDetails(502);
    expect(res.success).toBe(true);
    expect(res.data?.name).toBe('Global Prayer Night // December 20, 2026 // 6PM');
  });

  it('denies another Global date, a campus runsheet, and a failed roster lookup', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockSession.mockResolvedValue(makeGlobalRosteredSession());

    expect(await rockGetRunsheetDetails(501)).toEqual({ success: false, error: 'Runsheet not found.' });
    expect(await rockGetRunsheetDetails(600)).toEqual({ success: false, error: 'Runsheet not found.' });

    mockSession.mockResolvedValue(makeGlobalRosteredSession({ rosterLookupFailed: true }));
    expect(await rockGetRunsheetDetails(500)).toEqual({ success: false, error: 'Runsheet not found.' });
  });

  it('allows Group 46 Global Staff (without ALL) and ALL-tier view-only on Global channel 500', async () => {
    for (const viewOnlySession of [
      makeGlobalRosteredSession({ rolesMap: { viewer: ['46'] }, access: { campusIds: [], runsheetCampuses: [], runsheetEditCampuses: [] } }),
      makeGlobalRosteredSession({ rolesMap: { viewer: ['103375'] }, access: { campusIds: [], runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } }),
    ]) {
      mockSession.mockResolvedValue(viewOnlySession);
      const res = await rockGetRunsheetDetails(500);
      expect(res.success).toBe(true);
      expect(res.data?.name).toBe('Global Prayer Night // December 20, 2026 // 6PM');
    }
  });

  it('allows a campus viewer to load Global channel 500 (543 C1)', async () => {
    mockSession.mockResolvedValue(
      makeGlobalRosteredSession({ rolesMap: { viewer: ['20001'] }, access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] } }),
    );
    expect((await rockGetRunsheetDetails(500)).success).toBe(true);
  });

  it('denies a Grow-only editor and an unprivileged user on Global channel 500', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    for (const deniedSession of [
      makeGlobalRosteredSession({ rolesMap: { growEditor: ['19108'] }, access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] } }),
      makeGlobalRosteredSession({ rolesMap: {}, access: { campusIds: [], runsheetCampuses: [], runsheetEditCampuses: [] } }),
    ]) {
      mockSession.mockResolvedValue(deniedSession);
      const res = await rockGetRunsheetDetails(500);
      expect(res.success).toBe(false);
    }
  });

  it('denies a direct load of a Global channel with an active fill token until it clears', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    let foreignId: number | null = 424242;
    const baseImpl = mockRockGet.getMockImplementation();
    mockRockGet.mockImplementation((async (path: string, ...rest: unknown[]) => {
      if (path === '/ContentChannels/500') {
        return {
          Id: 500,
          Name: 'Global Prayer Night // December 20, 2026 // 6PM',
          Guid: GUID_DEC20,
          ForeignId: foreignId,
          ContentChannelTypeId: 13,
        };
      }
      return (baseImpl as (...args: unknown[]) => unknown)(path, ...rest);
    }) as never);

    for (const session of [
      makeGlobalRosteredSession(),
      makeGlobalRosteredSession({ rolesMap: { viewer: ['46'] }, access: { campusIds: [], runsheetCampuses: [], runsheetEditCampuses: [] } }),
    ]) {
      mockSession.mockResolvedValue(session);
      expect(await rockGetRunsheetDetails(500)).toEqual({ success: false, error: 'Runsheet not found.' });
    }

    foreignId = null;
    mockSession.mockResolvedValue(makeGlobalRosteredSession());
    expect((await rockGetRunsheetDetails(500)).success).toBe(true);
  });
});
