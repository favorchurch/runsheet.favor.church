import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockGetAvailableRunsheetChannels, rockFindRunsheetChannelsByDate } from '@/server-actions/rockGetAvailableRunsheetChannels';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));

describe('rockGetAvailableRunsheetChannels', () => {
  it('never lists master template channels, even for all-campus users', async () => {
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] },
    } as any);
    jest.mocked(rockGet).mockResolvedValue([
      { Id: 1, Name: 'MNL Crowne // October 4, 2099 // 10AM' },
      { Id: 2, Name: 'MNL // Runsheet Master Template' },
      { Id: 3, Name: 'Runsheet Master Template' },
    ]);

    const res = await rockGetAvailableRunsheetChannels(false);

    expect(res.success).toBe(true);
    expect(res.channels.map((c) => c.id)).toEqual([1]);
  });
});

describe('rockGetAvailableRunsheetChannels campus scoping', () => {
  const CHANNELS = [
    { Id: 11, Name: 'MNL Crowne // October 4, 2099 // 10AM' },
    { Id: 12, Name: 'BNE Service // October 4, 2099 // 10AM' },
    { Id: 13, Name: 'SEL Service // October 4, 2099 // 11AM' },
    { Id: 21, Name: 'MNL Crowne // October 4, 2020 // 10AM' },
    { Id: 22, Name: 'BNE Service // October 4, 2020 // 10AM' },
    { Id: 23, Name: 'SEL Service // October 4, 2020 // 11AM' },
    { Id: 31, Name: 'MNL Grow - Bible Essentials // September 29, 2020 // 7PM' },
  ];

  const campusUser = (view: string[], edit: string[]) => ({
    rolesMap: { editor: ['editor-1'] },
    access: { runsheetCampuses: view, runsheetEditCampuses: edit },
  });
  const PERSONAS: Record<string, any> = {
    MNL: campusUser(['MNL'], ['MNL']),
    BNE: campusUser(['BNE'], ['BNE']),
    SEL: campusUser(['SEL'], ['SEL']),
    Global: campusUser(['ALL'], ['ALL']),
    'GLB view-only': { rolesMap: { viewer: ['viewer-1'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(rockGet).mockImplementation(async (url: string) =>
      (url === '/Schedules'
        ? [{ Id: 477, Name: 'MNL Grow - Bible Essentials', iCalendarContent: '' }]
        : CHANNELS) as any,
    );
  });

  async function idsFor(session: any, includeArchived: boolean): Promise<number[]> {
    jest.mocked(getRockSession).mockResolvedValue(session);
    const res = await rockGetAvailableRunsheetChannels(includeArchived);
    expect(res.success).toBe(true);
    return res.channels.map((c) => c.id).sort((a, b) => a - b);
  }

  it.each([
    // Grow titles are MNL-marked, so MNL editors hold them by campus.
    ['MNL', [11, 21, 31]],
    ['BNE', [12, 22]],
    ['SEL', [13, 23]],
    ['Global', [11, 12, 13, 21, 22, 23, 31]],
    ['GLB view-only', [11, 12, 13]],
  ])('%s user with archived requested gets their campus, past runsheets only where they edit', async (persona, expected) => {
    expect(await idsFor(PERSONAS[persona], true)).toEqual(expected);
  });

  it.each([
    ['MNL', [11]],
    ['BNE', [12]],
    ['SEL', [13]],
    ['Global', [11, 12, 13]],
    ['GLB view-only', [11, 12, 13]],
  ])('%s user gets only upcoming runsheets without asking for archived', async (persona, expected) => {
    expect(await idsFor(PERSONAS[persona], false)).toEqual(expected);
  });

  it('keeps a secondary campus role from crossing the home campus (#100 Decision A)', async () => {
    // Home MNL, also holds a BNE view role: BNE stays hidden, upcoming or past.
    expect(await idsFor({ ...campusUser(['MNL', 'BNE'], ['MNL']), contact: { campusId: 1 } }, true)).toEqual([11, 21, 31]);
    // No trusted home campus and conflicting claims fail closed.
    expect(await idsFor(campusUser(['MNL', 'BNE'], ['MNL']), true)).toEqual([]);
  });

  it('lists past Grow runsheets for a Grow editor, but not for a Grow viewer', async () => {
    expect(
      await idsFor(
        { contact: { campusId: 1 }, rolesMap: { growEditor: ['19108'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } },
        true,
      ),
    ).toEqual([31]);
    expect(
      await idsFor(
        { contact: { campusId: 1 }, rolesMap: { growViewer: ['477:2020-09-29'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } },
        true,
      ),
    ).toEqual([]);
  });
});

describe('archived date lookup', () => {
  const date = '2020-10-04';

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(rockGet).mockImplementation(async (_url, query) => {
      const filter = (query as Record<string, string>)?.$filter || '';
      if (filter.includes('Id lt 100')) return [
        { Id: 10, Name: 'BNE Special // October 4, 2020 // 4PM' },
        { Id: 9, Name: 'MNL Special // October 4, 2020 // 4PM' },
      ];
      if (filter.includes('Id lt 9')) return [];
      return Array.from({ length: 200 }, (_, i) => ({
        Id: 299 - i, Name: 'MNL New // October 4, 2099 // 10AM',
      }));
    });
  });

  it('finds an authorized archive beyond the latest 200 and excludes other campuses', async () => {
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);
    expect((await rockFindRunsheetChannelsByDate(date, 'MNL')).channels.map((channel) => channel.id)).toEqual([9]);
    expect((await rockFindRunsheetChannelsByDate(date, 'BNE')).channels).toEqual([]);
  });

  it('never returns archives to a viewer without edit access', async () => {
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { viewer: ['viewer-1'] },
      access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] },
    } as any);
    expect((await rockFindRunsheetChannelsByDate(date, null)).channels).toEqual([]);
  });
});
