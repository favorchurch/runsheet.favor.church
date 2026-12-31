import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { getServerSession } from '@/auth0-hooks/server/getServerSession';
import { resolvePageUser } from '@/components/auth/resolvePageUser';
import { editorOf, rosteredVolunteer } from '@/lib/v3/services/testSessions';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { getAccessGateState } from '@/lib/permissions';
import ServicesPage from '../../(list)/services/page';

jest.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
jest.mock('@/v3/events/events.css', () => ({}));
jest.mock('@/v3/services/services.css', () => ({}));
jest.mock('@/v3/templates/templates.css', () => ({}));
jest.mock('@/v3/ui/mini-loading.css', () => ({}));
jest.mock('next/navigation', () => ({
  redirect: jest.fn((to: string) => {
    throw new Error(`redirect ${to}`);
  }),
}));
jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/components/auth/resolvePageUser', () => ({ resolvePageUser: jest.fn() }));
jest.mock('@/lib/permissions', () => ({
  ...jest.requireActual<typeof import('@/lib/permissions')>('@/lib/permissions'),
  getAccessGateState: jest.fn(),
}));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn(async () => ({ success: false })) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('@/server-actions/v3/services/planningOptions', () => ({ getServicePlanningOptions: jest.fn(async () => ({ campuses: [] })) }));
jest.mock('@/v3/events/access', () => ({ eventAccess: () => null }));
jest.mock('@/v3/services/global/loadGlobalList', () => ({ hasGlobalAccess: () => false, loadGlobalList: jest.fn() }));
jest.mock('@/v3/services/ServicesPageClient', () => ({ ServicesPageClient: () => null }));
jest.mock('@/server-actions/v3/global/createGlobalRunsheet', () => ({}));
jest.mock('@/server-actions/v3/batch/createBatch', () => ({}));
jest.mock('@/server-actions/v3/batch/getBatchOptions', () => ({}));
jest.mock('@/server-actions/v3/services/createService', () => ({}));
jest.mock('@/server-actions/v3/services/getScheduleChoices', () => ({}));
jest.mock('@/server-actions/v3/templates/templateActions', () => ({ listTemplates: jest.fn(async () => ({ success: false })) }));

const CHANNELS = [
  { Id: 1, Name: 'MNL Crowne // December 13, 2026 // 9AM' },
  { Id: 2, Name: 'MNL Kids Church // December 13, 2026 // 9AM' },
  { Id: 6, Name: 'MNL // December 13, 2026 // Runsheet Master Template' },
  { Id: 7, Name: 'Global Prayer // December 13, 2026 // 9AM' },
];
const ARRIVAL = { campus: 'MNL', date: '2026-12-13', time: '09:00', type: 'sunday' };

/** The page's answer: where it redirected, or the props it gave the Services screen. */
async function open(query: Record<string, string | string[]>) {
  try {
    const element = await ServicesPage({ searchParams: Promise.resolve(query) });
    const data = await (element.props as { data: Promise<{ initialCampus: string | null }> }).data;
    return { campus: data.initialCampus };
  } catch (error) {
    const to = /^redirect (.*)$/.exec((error as Error).message);
    if (!to) throw error;
    return { to: to[1] };
  }
}

function signIn(session: unknown) {
  jest.mocked(getServerSession).mockResolvedValue({ user: {} } as never);
  jest.mocked(resolvePageUser).mockResolvedValue(session as never);
  jest.mocked(getRockSession).mockResolvedValue(session as never);
}

const flag = process.env.RSVP_LINK_ENABLED;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date('2026-12-13T02:00:00Z') });
  process.env.RSVP_LINK_ENABLED = 'true';
  jest.mocked(getAccessGateState).mockReturnValue('allowed');
  jest.mocked(rockGet).mockResolvedValue(CHANNELS as never);
  signIn(editorOf('MNL'));
});

afterEach(() => {
  jest.useRealTimers();
  if (flag === undefined) delete process.env.RSVP_LINK_ENABLED;
  else process.env.RSVP_LINK_ENABLED = flag;
});

describe('arrival from RSVP on /services', () => {
  it('opens the one runsheet that matches, leaving out templates and Global runsheets', async () => {
    expect(await open(ARRIVAL)).toEqual({ to: '/services/1' });
    expect(await open({ ...ARRIVAL, type: 'kids' })).toEqual({ to: '/services/2' });
  });

  it('treats a runsheet the person may not view as no match', async () => {
    signIn(rosteredVolunteer(['kids:MNL:2026-12-13:09:00:00']));
    expect(await open(ARRIVAL)).toEqual({ campus: 'MNL' });
    expect(await open({ ...ARRIVAL, type: 'kids' })).toEqual({ to: '/services/2' });
  });

  it('shows the list on the asked campus when nothing matches', async () => {
    signIn({ ...editorOf('MNL'), access: { campusIds: [], runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] } });
    jest.mocked(rockGet).mockResolvedValue([...CHANNELS, { Id: 4, Name: 'BNE Sunday // December 13, 2026 // 8AM' }] as never);
    expect(await open({ ...ARRIVAL, campus: 'BNE' })).toEqual({ campus: 'BNE' });
    expect(await open({ campus: 'BNE', date: '2026-12-13', type: 'sunday' })).toEqual({ campus: 'BNE' });
    expect(await open({ ...ARRIVAL, campus: 'BNE', time: 'morning' })).toEqual({ campus: 'BNE' });
  });

  it.each([undefined, 'TRUE', 'false'])('ignores the values with RSVP_LINK_ENABLED=%s and keeps the campus', async (value) => {
    if (value === undefined) delete process.env.RSVP_LINK_ENABLED;
    else process.env.RSVP_LINK_ENABLED = value;
    expect(await open(ARRIVAL)).toEqual({ campus: 'MNL' });
  });

  it('brings a signed-out person back to the whole address after sign-in', async () => {
    jest.mocked(getServerSession).mockResolvedValue(null);
    const { to } = await open(ARRIVAL);
    const returnTo = new URL(to!, 'https://runsheet.example.test').searchParams.get('returnTo');
    expect(returnTo).toBe('/services?campus=MNL&date=2026-12-13&time=09%3A00&type=sunday');
  });

  it('returns a signed-out person to plain /services while off', async () => {
    delete process.env.RSVP_LINK_ENABLED;
    jest.mocked(getServerSession).mockResolvedValue(null);
    expect(await open(ARRIVAL)).toEqual({ to: '/signin?returnTo=%2Fservices' });
  });
});
