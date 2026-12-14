import HomePage from '@/app/(v3)/page';
import { loadHomeSections } from '@/v3/home/loadHome';
import { loadRoster } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';

jest.mock('@/v3/home/home.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/roster/loadRoster', () => ({ loadRoster: jest.fn() }));
jest.mock('@/v3/home/loadHome', () => ({ loadHomeSections: jest.fn() }));
jest.mock('@/v3/home/HomePageClient', () => ({ HomePageClient: () => null }));

const LOADED = {
  today: '2026-12-13',
  campus: 'MNL' as const,
  campusName: 'Manila',
  data: { state: 'ready' as const, assignments: [] },
  months: { first: '2026-12', last: '2027-12' },
  loadedAt: '9:46 AM',
  version: 'v1',
};

describe('/ (Home) page', () => {
  const SECTIONS = {
    services: { state: 'ready' as const, items: [] },
    changes: { state: 'error' as const },
    canPlan: null,
  };
  beforeEach(() => {
    jest.mocked(loadRoster).mockReset().mockResolvedValue(LOADED);
    jest.mocked(loadHomeSections).mockReset().mockResolvedValue(SECTIONS);
  });

  it('re-checks the gate for / and reads the roster for that user', async () => {
    const user = { contact: { id: 7 }, rolesMap: {} };
    jest.mocked(requireV3User).mockResolvedValue(user as never);
    const element = await HomePage();
    expect(requireV3User).toHaveBeenCalledWith('/');
    expect(loadRoster).toHaveBeenCalledWith(user);
    expect(loadHomeSections).toHaveBeenCalledWith({ campus: 'MNL', today: '2026-12-13', assignments: [] });
    expect(element.props).toMatchObject({
      today: '2026-12-13',
      campusName: 'Manila',
      canPlan: false,
      version: 'v1',
      services: SECTIONS.services,
      changes: SECTIONS.changes,
    });
  });

  it('takes planning rights from the services list, and from the roles only when the list failed', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 }, rolesMap: { editor: ['MNL'] } } as never);
    expect((await HomePage()).props.canPlan).toBe(true);
    jest.mocked(loadHomeSections).mockResolvedValue({ ...SECTIONS, canPlan: false });
    expect((await HomePage()).props.canPlan).toBe(false);
  });

  it('reads nothing when the gate turns the visitor away', async () => {
    jest.mocked(requireV3User).mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(HomePage()).rejects.toThrow('NEXT_REDIRECT');
    expect(loadRoster).not.toHaveBeenCalled();
    expect(loadHomeSections).not.toHaveBeenCalled();
  });
});
