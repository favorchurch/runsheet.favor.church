import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { listServices } from '@/server-actions/v3/services/listServices';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

// Kids and Grow runsheets reach only the team side of the campus (#189): a same-campus Ministry
// Team member of another team sees the campus's other runsheets and nothing else.
const FAR = 'December 20, 2099';
const CHANNELS = [
  { Id: 1, Name: `MNL Crowne // ${FAR} // 9AM`, ContentChannelTypeId: 13 },
  { Id: 2, Name: `MNL Kids Church // ${FAR} // 9AM`, ContentChannelTypeId: 13 },
  { Id: 3, Name: 'MNL Grow - Basics // December 19, 2099 // 2PM', ContentChannelTypeId: 13 },
  { Id: 4, Name: `MNL FY Night // December 18, 2099 // 7PM`, ContentChannelTypeId: 13 },
  { Id: 5, Name: `BNE Kids // ${FAR} // 9AM`, ContentChannelTypeId: 13 },
];
const GROW_SCHEDULES = [{ id: 477, name: 'MNL Grow - Basics', iCalendarContent: '', effectiveEndDate: null }];

const base = { contact: { campusId: 1 } };
const mnl = (extra: Record<string, string[]>, rolesMap: Record<string, string[]> = { viewer: ['1'] }) => ({
  ...base,
  rolesMap,
  access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] as string[], ...extra },
});

const SESSIONS: Record<string, { session: unknown; kids: boolean; grow: boolean }> = {
  'plain Ministry Team member': { session: mnl({}), kids: false, grow: false },
  'K1 staff or pastor': { session: mnl({ teamRunsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] }, { editor: ['1'], viewer: ['1'] }), kids: true, grow: true },
  'K2 department admin': { session: mnl({ teamRunsheetCampuses: ['MNL'] }), kids: true, grow: true },
  'K3 team leader': { session: mnl({ teamRunsheetCampuses: ['MNL'] }), kids: true, grow: true },
  'K4 events team member': { session: mnl({ teamRunsheetCampuses: ['MNL'] }), kids: true, grow: true },
  'KT Kids Ministry Team member': { session: mnl({ kidsTeamCampuses: ['MNL'] }), kids: true, grow: false },
  'GT MNL Grow Team member': { session: mnl({ growTeamCampuses: ['MNL'] }), kids: false, grow: true },
  'G global edit group': {
    session: { rolesMap: { editor: ['2'], viewer: ['2'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] } },
    kids: true,
    grow: true,
  },
};

const session = jest.mocked(getRockSession);
const byId = (a: number, b: number) => a - b;
const isGlobal = (s: unknown) => (s as { access: { runsheetCampuses: string[] } }).access.runsheetCampuses.includes('ALL');

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(fetchGrowSchedules).mockResolvedValue(GROW_SCHEDULES);
  jest.mocked(rockGet).mockImplementation((async (path: string) => {
    const one = /^\/ContentChannels\/(\d+)$/.exec(path);
    if (one) {
      const channel = CHANNELS.find((c) => c.Id === Number(one[1]));
      if (!channel) throw new Error('Rock API error: 404 Not Found');
      return channel;
    }
    if (path === '/ContentChannels') return CHANNELS;
    return [];
  }) as never);
});

const listed = async (s: unknown) => {
  session.mockResolvedValue(s as never);
  const result = await listServices();
  return result.ok ? result.groups.flatMap((g) => g.services.map((r) => r.id)).sort(byId) : null;
};

describe.each(Object.entries(SESSIONS))('%s', (_who, { session: s, kids, grow }) => {
  // The BNE Kids runsheet is never listed to a Manila home campus; only a global session sees it.
  const expected = [1, 4, ...(kids ? [2] : []), ...(grow ? [3] : []), ...(isGlobal(s) ? [5] : [])].sort(byId);

  it('lists Kids and Grow runsheets only when on the team (listServices)', async () => {
    expect(await listed(s)).toEqual(expected);
  });

  it('lists Kids and Grow runsheets only when on the team (rockGetAvailableRunsheetChannels)', async () => {
    session.mockResolvedValue(s as never);
    const res = await rockGetAvailableRunsheetChannels(false);
    expect(res.success).toBe(true);
    expect(res.channels.map((c) => c.id).sort(byId)).toEqual(expected);
  });

  it('opens a Kids and a Grow runsheet directly only when on the team (rockGetRunsheetDetails)', async () => {
    session.mockResolvedValue(s as never);
    expect((await rockGetRunsheetDetails(2)).success).toBe(kids);
    expect((await rockGetRunsheetDetails(3)).success).toBe(grow);
    expect((await rockGetRunsheetDetails(1)).success).toBe(true);
  });

  it('answers the same for edit access to a Kids and a Grow runsheet', async () => {
    const canEdit = (s as { access: { runsheetEditCampuses: string[] } }).access.runsheetEditCampuses.length > 0;
    expect((await assertRunsheetEditAccess(s as never, 2)).allowed).toBe(kids && canEdit);
    expect((await assertRunsheetEditAccess(s as never, 3)).allowed).toBe(grow && canEdit);
  });
});

describe('Kids and Grow stay refused, with the same answer as a missing runsheet', () => {
  const plain = SESSIONS['plain Ministry Team member'].session;

  it('a plain member gets not-found on a direct open and on a save lookup', async () => {
    session.mockResolvedValue(plain as never);
    const refused = await rockGetRunsheetDetails(2);
    const missing = await rockGetRunsheetDetails(999);
    expect(refused).toEqual(missing);
    const editor = mnl({ runsheetEditCampuses: ['MNL'] }, { editor: ['1'], viewer: ['1'] });
    expect(await assertRunsheetEditAccess(editor as never, 2)).toEqual(await assertRunsheetEditAccess(editor as never, 999));
  });

  it('a plain member is refused the roster of a Kids or Grow runsheet, and not of a Sunday one', async () => {
    session.mockResolvedValue(plain as never);
    const kids = await rockGetRosterAssignments(CHANNELS[1].Name);
    const grow = await rockGetRosterAssignments(CHANNELS[2].Name);
    expect(kids).toMatchObject({ success: false, error: 'You do not have access to this runsheet.' });
    expect(grow).toMatchObject({ success: false, error: 'You do not have access to this runsheet.' });
    const sunday = await rockGetRosterAssignments(CHANNELS[0].Name);
    expect(sunday).not.toMatchObject({ error: 'You do not have access to this runsheet.' });
  });

  it('a Grow team member is refused the Kids roster but not the Grow one', async () => {
    session.mockResolvedValue(SESSIONS['GT MNL Grow Team member'].session as never);
    expect(await rockGetRosterAssignments(CHANNELS[1].Name)).toMatchObject({ success: false, error: 'You do not have access to this runsheet.' });
    expect(await rockGetRosterAssignments(CHANNELS[2].Name)).not.toMatchObject({ error: 'You do not have access to this runsheet.' });
  });

  it('a Kids team member is refused the Grow roster but not the Kids one', async () => {
    session.mockResolvedValue(SESSIONS['KT Kids Ministry Team member'].session as never);
    expect(await rockGetRosterAssignments(CHANNELS[2].Name)).toMatchObject({ success: false, error: 'You do not have access to this runsheet.' });
    expect(await rockGetRosterAssignments(CHANNELS[1].Name)).not.toMatchObject({ error: 'You do not have access to this runsheet.' });
  });
});
