import RosterPage from '@/app/(v3)/roster/page';
import { loadRoster } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';

jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/roster/loadRoster', () => ({ loadRoster: jest.fn() }));
jest.mock('@/v3/roster/RosterPageClient', () => ({ RosterPageClient: () => null }));

describe('/roster page', () => {
  it('re-checks the gate for /roster before reading the roster for that user', async () => {
    const user = { contact: { id: 7 } };
    jest.mocked(requireV3User).mockResolvedValue(user as never);
    jest.mocked(loadRoster).mockResolvedValue({
      today: '2026-12-13',
      campus: 'MNL',
      campusName: 'Manila',
      data: { state: 'ready', assignments: [] },
      months: { first: '2026-12', last: '2027-12' },
      loadedAt: '9:46 AM',
      version: 'v1',
    });
    const element = await RosterPage();
    expect(requireV3User).toHaveBeenCalledWith('/roster');
    expect(loadRoster).toHaveBeenCalledWith(user);
    expect(element.props).toMatchObject({ today: '2026-12-13', version: 'v1', loadedAt: '9:46 AM' });
  });

  it('reads nothing when the gate turns the visitor away', async () => {
    jest.mocked(loadRoster).mockClear();
    jest.mocked(requireV3User).mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(RosterPage()).rejects.toThrow('NEXT_REDIRECT');
    expect(loadRoster).not.toHaveBeenCalled();
  });
});
