/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { cookies, headers } from 'next/headers';
import V3Layout from '@/app/(v3)/layout';
import ServiceWorkspacePage from '@/app/(v3)/services/[channelId]/page';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { requireV3User, resolveV3Gate } from '@/v3/signin/gate';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { ConnectedOfflineWorkspace } from '../ConnectedOfflineWorkspace';
import { OfflineSupport } from '../OfflineSupport';

/*
 * A16: the live service route renders T15's offline workspace composed with T21's edit visit, keyed
 * to the signed-in person and the runsheet's campus, and the V3 layout mounts OfflineSupport.
 */

jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/server-actions/v3/shell/readLiveNavigation', () => ({ readLiveNavigation: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
// The page checks ids with the shared Rock int4 rule; its module also loads the Rock session, which jsdom cannot.
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  PG_INT4_MAX: 2_147_483_647,
  isValidChannelId: (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647,
}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn(), resolveV3Gate: jest.fn() }));
jest.mock('@/v3/workspace/loadSongs', () => ({ loadWorkspaceSongs: jest.fn() }));
jest.mock('next/headers', () => ({ headers: jest.fn(), cookies: jest.fn() }));
jest.mock('next/navigation', () => ({
  usePathname: () => '/services/42',
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT: ${url}`);
  }),
}));
jest.mock('@/v3/shell/V3Root', () => ({
  V3Root: ({ children }: { children: React.ReactNode }) => <div className="v3">{children}</div>,
}));
jest.mock('../OfflineSupport', () => ({ OfflineSupport: jest.fn(() => null) }));
jest.mock('../ConnectedOfflineWorkspace', () => {
  const actual = jest.requireActual('../ConnectedOfflineWorkspace');
  return { ConnectedOfflineWorkspace: jest.fn((props) => actual.ConnectedOfflineWorkspace(props)) };
});
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));

const mockPlan = jest.mocked(getServicePlan);
const mockUser = jest.mocked(requireV3User);
const mockGate = jest.mocked(resolveV3Gate);
const mockOffline = jest.mocked(ConnectedOfflineWorkspace);
const mockSupport = jest.mocked(OfflineSupport);

const MARA = { sub: '1', email: 'mara@example.test', contact: { id: 77, fullName: 'Mara Santos', campusId: 1 } } as never;

async function open(name: string, user: unknown = MARA) {
  mockUser.mockResolvedValueOnce(user as never);
  mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: true }), channelId: 42, name } });
  render(await ServiceWorkspacePage({ params: Promise.resolve({ channelId: '42' }) }));
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.mocked(loadWorkspaceSongs).mockResolvedValue({});
});

describe('/services/[channelId] offline (A16)', () => {
  it("renders the offline workspace for the signed-in person and the runsheet's campus, with the planner controls", async () => {
    await open('BNE Sunday Service // December 20, 2026 // 9AM');
    expect(mockOffline).toHaveBeenCalled();
    expect(mockOffline.mock.calls[0][0]).toMatchObject({ identity: { personId: 77, campus: 'BNE' }, schedule: expect.objectContaining({ campusName: 'Brisbane' }) });
    expect(document.querySelector('.v3-off-ws')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bulk edit' })).toBeInTheDocument();
  });

  it("falls back to the person's home campus when the runsheet name has no campus", async () => {
    await open('Sunday Service // December 20, 2026 // 9AM');
    expect(mockOffline.mock.calls[0][0].identity).toEqual({ personId: 77, campus: runsheetHomeCampus(MARA) });
    expect(runsheetHomeCampus(MARA)).toBeTruthy();
  });

  it('keeps the edit visit on a running service: editing on, and Finish editing returns to reading', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-13T01:47:00Z') }); // 9:47 AM Manila
    try {
      await open('MNL Sunday Service // December 13, 2026 // 9AM');
      expect(document.querySelector('.v3-off-ws')).toBeInTheDocument();
      expect(screen.queryByText('Editing is off during the service')).toBeNull();
      expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Finish editing and return to reading' }));
      expect(screen.getByText('Editing is off during the service')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add activity' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Bulk edit' })).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('stays online-only without a Rock person to key the device copy to', async () => {
    await open('Sunday Service // December 20, 2026 // 9AM', { sub: '1' });
    expect(mockOffline).not.toHaveBeenCalled();
    expect(document.querySelector('.v3-off-ws')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
  });
});

describe('(v3) layout offline support (A16)', () => {
  beforeEach(() => {
    jest.mocked(headers).mockResolvedValue(new Headers({ 'x-runsheet-path': '/roster' }) as never);
    jest.mocked(cookies).mockResolvedValue({ get: () => undefined } as never);
  });

  it('mounts OfflineSupport inside the shell for the signed-in person', async () => {
    mockGate.mockResolvedValueOnce({ state: 'allowed', user: MARA });
    render(await V3Layout({ children: <p>page body</p> }));
    expect(mockSupport).toHaveBeenCalledWith({ personId: 77 }, undefined);
    expect(screen.getByRole('main')).toHaveTextContent('page body');
  });

  it('hands OfflineSupport no person when the session has no Rock contact', async () => {
    mockGate.mockResolvedValueOnce({ state: 'allowed', user: { sub: '1', email: 'x@example.test' } as never });
    render(await V3Layout({ children: <p>page body</p> }));
    expect(mockSupport).toHaveBeenCalledWith({ personId: null }, undefined);
  });
});
