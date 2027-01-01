import RosterPage from '@/app/(v3)/roster/page';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { loadLeaderScope, loadRosterData, loadViewerScope, rosterFrame } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';

jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/ui/mini-loading.css', () => ({}));
jest.mock('@/v3/roster/leader/leader.css', () => ({}));
// The page asks for the editor stylesheet: counted on the global because the mock runs as the page's imports are read.
jest.mock('@/v3/roster/viewer/viewer.css', () => ({}));
jest.mock('@/v3/roster/leader/edit/edit.css', () => {
  const counter = globalThis as { editCssLoads?: number };
  counter.editCssLoads = (counter.editCssLoads ?? 0) + 1;
  return {};
});
jest.mock('@/v3/ui/campus-menu/campus-menu.css', () => ({}));
const mockJar = new Map<string, { value: string }>();
jest.mock('next/headers', () => ({ cookies: async () => mockJar }));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/roster/loadRoster', () => ({
  rosterFrame: jest.fn(),
  loadRosterData: jest.fn(),
  loadLeaderScope: jest.fn(),
  loadViewerScope: jest.fn(),
}));
jest.mock('@/v3/roster/RosterPageClient', () => ({ RosterPageClient: () => null }));

const FRAME = {
  today: '2026-12-13',
  campus: 'MNL' as const,
  campusName: 'Manila',
  months: { first: '2026-12', last: '2027-12' },
  loadedAt: '9:46 AM',
  version: 'v1',
};

describe('/roster page', () => {
  beforeEach(() => {
    mockJar.clear();
    jest.mocked(rosterFrame).mockReset().mockReturnValue(FRAME);
    jest.mocked(loadRosterData).mockReset();
    jest.mocked(loadLeaderScope).mockReset();
    jest.mocked(loadViewerScope).mockReset();
  });

  it('re-checks the gate for /roster, then hands the screen its frame and the read still in flight', async () => {
    const user = { contact: { id: 7 } };
    jest.mocked(requireV3User).mockResolvedValue(user as never);
    // A read that has not settled: the page must not wait for it.
    const pending = new Promise<never>(() => undefined);
    jest.mocked(loadRosterData).mockReturnValue(pending);
    const element = await RosterPage();
    expect(requireV3User).toHaveBeenCalledWith('/roster');
    expect(rosterFrame).toHaveBeenCalledWith(user);
    expect(loadRosterData).toHaveBeenCalledWith(FRAME);
    expect(element.props).toMatchObject({ stamp: viewerStamp(user as never), today: '2026-12-13', version: 'v1', loadedAt: '9:46 AM', months: FRAME.months });
    expect(element.props.data).toBe(pending);
  });

  it('streams the leader scope beside the roster without waiting for it, with the home campus', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 } } as never);
    const scope = new Promise<never>(() => undefined);
    jest.mocked(loadLeaderScope).mockReturnValue(scope);
    jest.mocked(loadRosterData).mockReturnValue(new Promise<never>(() => undefined));
    const element = await RosterPage();
    expect(loadLeaderScope).toHaveBeenCalledTimes(1);
    expect(element.props.leader).toEqual({ scope, homeCampus: 'MNL' });
  });

  it('streams the viewer scope beside the roster without waiting for it, with the home campus', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 } } as never);
    const scope = new Promise<never>(() => undefined);
    jest.mocked(loadViewerScope).mockReturnValue(scope);
    jest.mocked(loadRosterData).mockReturnValue(new Promise<never>(() => undefined));
    const element = await RosterPage();
    expect(loadViewerScope).toHaveBeenCalledTimes(1);
    expect(element.props.viewer).toEqual({ scope, homeCampus: 'MNL' });
    expect(element.props.view).toBeUndefined();
  });

  it('opens on the Team grid for ?view=team and sends a signed-out visitor back to it', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 } } as never);
    jest.mocked(loadRosterData).mockReturnValue(new Promise<never>(() => undefined));
    const element = await RosterPage({ searchParams: Promise.resolve({ view: 'team' }) });
    expect(requireV3User).toHaveBeenCalledWith('/roster?view=team');
    expect(element.props.view).toBe('team');
  });

  it('takes the first value of a repeated ?view=team', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 } } as never);
    jest.mocked(loadRosterData).mockReturnValue(new Promise<never>(() => undefined));
    const element = await RosterPage({ searchParams: Promise.resolve({ view: ['team', 'team'] }) });
    expect(requireV3User).toHaveBeenCalledWith('/roster?view=team');
    expect(element.props.view).toBe('team');
  });

  it('ignores any other view value', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 } } as never);
    jest.mocked(loadRosterData).mockReturnValue(new Promise<never>(() => undefined));
    const element = await RosterPage({ searchParams: Promise.resolve({ view: 'member' }) });
    expect(requireV3User).toHaveBeenCalledWith('/roster');
    expect(element.props.view).toBeUndefined();
  });

  it('draws the calendar hidden from the first paint for the person who hid it on this device, and for no one else', async () => {
    jest.mocked(loadRosterData).mockReturnValue(new Promise<never>(() => undefined));
    mockJar.set('runsheet-v3-roster-cal-7', { value: 'hidden' });
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 } } as never);
    expect((await RosterPage()).props.calendarHidden).toBe(true);
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 8 } } as never);
    expect((await RosterPage()).props.calendarHidden).toBe(false);
    jest.mocked(requireV3User).mockResolvedValue({ contact: {} } as never);
    expect((await RosterPage()).props.calendarHidden).toBe(false);
  });

  it('loads the leader editor stylesheet with the page', () => {
    expect((globalThis as { editCssLoads?: number }).editCssLoads).toBeGreaterThan(0);
  });

  it('reads nothing when the gate turns the visitor away', async () => {
    jest.mocked(requireV3User).mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(RosterPage()).rejects.toThrow('NEXT_REDIRECT');
    expect(rosterFrame).not.toHaveBeenCalled();
    expect(loadRosterData).not.toHaveBeenCalled();
    expect(loadLeaderScope).not.toHaveBeenCalled();
    expect(loadViewerScope).not.toHaveBeenCalled();
  });
});
