import HomePage from '@/app/(v3)/page';
import { loadRoster } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';

jest.mock('@/v3/home/home.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/roster/loadRoster', () => ({ loadRoster: jest.fn() }));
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
  beforeEach(() => jest.mocked(loadRoster).mockReset().mockResolvedValue(LOADED));

  it('re-checks the gate for / and reads the roster for that user', async () => {
    const user = { contact: { id: 7 }, rolesMap: {} };
    jest.mocked(requireV3User).mockResolvedValue(user as never);
    const element = await HomePage();
    expect(requireV3User).toHaveBeenCalledWith('/');
    expect(loadRoster).toHaveBeenCalledWith(user);
    expect(element.props).toMatchObject({ today: '2026-12-13', campusName: 'Manila', canPlan: false, version: 'v1' });
  });

  it('runsheet editors get the planner Home', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 }, rolesMap: { editor: ['MNL'] } } as never);
    const element = await HomePage();
    expect(element.props.canPlan).toBe(true);
  });

  it('reads nothing when the gate turns the visitor away', async () => {
    jest.mocked(requireV3User).mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(HomePage()).rejects.toThrow('NEXT_REDIRECT');
    expect(loadRoster).not.toHaveBeenCalled();
  });
});
