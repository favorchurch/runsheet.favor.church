import HomePage from '@/app/(v3)/page';
import { homeChangesSection, homeServicesSection, loadHomeList, readHomeChanges } from '@/v3/home/loadHome';
import { loadRosterData, rosterFrame } from '@/v3/roster/loadRoster';
import { plannerCampuses } from '@/lib/v3/services/servicePermissions';
import { requireV3User } from '@/v3/signin/gate';

jest.mock('@/v3/events/events.css', () => ({}));
jest.mock('@/v3/home/home.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/ui/mini-loading.css', () => ({}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/roster/loadRoster', () => ({ rosterFrame: jest.fn(), loadRosterData: jest.fn() }));
jest.mock('@/v3/home/loadHome', () => ({
  loadHomeList: jest.fn(),
  readHomeChanges: jest.fn(),
  homeServicesSection: jest.fn(),
  homeChangesSection: jest.fn(),
}));
jest.mock('@/lib/v3/services/servicePermissions', () => ({ plannerCampuses: jest.fn() }));
jest.mock('@/v3/home/HomePageClient', () => ({ HomePageClient: () => null }));

const FRAME = {
  today: '2026-12-13',
  campus: 'MNL' as const,
  campusName: 'Manila',
  months: { first: '2026-12', last: '2027-12' },
  loadedAt: '9:46 AM',
  version: 'v1',
};
const LIST = { ok: true as const, rows: [], canPlan: true };
const READS = { changed: new Map(), failed: false, readsOk: 0 };
const SERVICES = { state: 'ready' as const, items: [] };
const CHANGES = { state: 'error' as const };

describe('/ (Home) page', () => {
  beforeEach(() => {
    jest.mocked(rosterFrame).mockReset().mockReturnValue(FRAME);
    jest.mocked(loadRosterData).mockReset().mockResolvedValue({ state: 'ready', assignments: [] });
    jest.mocked(loadHomeList).mockReset().mockResolvedValue(LIST);
    jest.mocked(readHomeChanges).mockReset().mockResolvedValue(READS);
    jest.mocked(homeServicesSection).mockReset().mockReturnValue(SERVICES);
    jest.mocked(homeChangesSection).mockReset().mockReturnValue(CHANGES);
    jest.mocked(plannerCampuses).mockReset().mockReturnValue([]);
  });

  it('re-checks the gate for / and starts every read for that user without waiting for any', async () => {
    const user = { contact: { id: 7 }, rolesMap: {} };
    jest.mocked(requireV3User).mockResolvedValue(user as never);
    jest.mocked(loadRosterData).mockReturnValue(new Promise(() => undefined));
    jest.mocked(loadHomeList).mockReturnValue(new Promise(() => undefined));
    const element = await HomePage();
    expect(requireV3User).toHaveBeenCalledWith('/');
    expect(rosterFrame).toHaveBeenCalledWith(user, expect.any(Date));
    expect(loadRosterData).toHaveBeenCalledWith(FRAME);
    expect(loadHomeList).toHaveBeenCalledWith({ campus: 'MNL', today: '2026-12-13' });
    expect(element.props).toMatchObject({ today: '2026-12-13', campusName: 'Manila', version: 'v1', loadedAt: '9:46 AM', canPlan: false });
  });

  it('streams each section from its own reads', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 }, rolesMap: {} } as never);
    const assignments = [{ attendanceId: 1 }];
    jest.mocked(loadRosterData).mockResolvedValue({ state: 'ready', assignments } as never);
    const element = await HomePage();
    await expect(element.props.roster).resolves.toEqual({ state: 'ready', assignments });
    await expect(element.props.services).resolves.toBe(SERVICES);
    await expect(element.props.changes).resolves.toBe(CHANGES);
    expect(homeServicesSection).toHaveBeenCalledWith(LIST, READS, assignments, expect.any(Date));
    expect(homeChangesSection).toHaveBeenCalledWith(LIST, READS, expect.any(Date));
  });

  it('gives the roster-less services section no assignments when the roster failed', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 }, rolesMap: {} } as never);
    jest.mocked(loadRosterData).mockResolvedValue({ state: 'error' });
    await (await HomePage()).props.services;
    expect(homeServicesSection).toHaveBeenCalledWith(LIST, READS, [], expect.any(Date));
  });

  it('takes planning rights from the campuses the person may plan in, without waiting for the list', async () => {
    const user = { contact: { id: 7 }, rolesMap: {} };
    jest.mocked(requireV3User).mockResolvedValue(user as never);
    jest.mocked(plannerCampuses).mockReturnValue(['MNL']);
    expect((await HomePage()).props.canPlan).toBe(true);
    expect(plannerCampuses).toHaveBeenCalledWith(user);
    jest.mocked(plannerCampuses).mockReturnValue([]);
    expect((await HomePage()).props.canPlan).toBe(false);
  });

  it('reads nothing when the gate turns the visitor away', async () => {
    jest.mocked(requireV3User).mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(HomePage()).rejects.toThrow('NEXT_REDIRECT');
    expect(loadRosterData).not.toHaveBeenCalled();
    expect(loadHomeList).not.toHaveBeenCalled();
  });
});
