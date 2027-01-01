import { PassThrough } from 'stream';
import type { ReactNode } from 'react';
import { getSession } from '@auth0/nextjs-auth0';
import V3Layout from '@/app/(v3)/layout';
import OfflineShellPage from '@/app/(v3)/offline/page';
import HomePage from '@/app/(v3)/page';
import ServicePage from '@/app/(v3)/services/[channelId]/page';
import { ROCK_PERSON_ID_CLAIM } from '@/auth0-hooks/server/claims';
import { rockResolveAccess } from '@/server-actions/internal/rockResolveAccess';
import { SignInScreen } from '@/v3/signin/SignInScreen';
import { readLiveNavigation } from '@/server-actions/v3/shell/readLiveNavigation';

/*
 * One open of a V3 page, streamed as the server does it, with the real gate: only Auth0, Rock and the page's
 * own data are stood in for. React's cache() is per request on the server and does nothing here, so it is
 * given a memo that starts anew with each open.
 */
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  cache: (work: (...args: unknown[]) => unknown) => {
    const answers = new Map<string, unknown>();
    return (...args: unknown[]) => {
      const key = JSON.stringify([mockOpens, args]);
      if (!answers.has(key)) answers.set(key, work(...args));
      return answers.get(key);
    };
  },
}));
let mockOpens = 0;
let mockPath = '/';
let mockRail = '';
jest.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-runsheet-path': mockPath }),
  cookies: async () => ({ get: (name: string) => (name === 'runsheet-v3-rail' && mockRail ? { value: mockRail } : undefined) }),
}));
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath.split('?')[0],
  useRouter: () => ({}),
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT: ${url}`); },
}));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockResolveAccess', () => ({ rockResolveAccess: jest.fn() }));
jest.mock('@/server-actions/sessionCache', () => ({ getSessionCache: async () => null, setSessionCache: async () => undefined, clearSessionCache: async () => undefined }));
jest.mock('@/server-actions/v3/shell/readLiveNavigation', () => ({ readLiveNavigation: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/shell/connectedAssistants', () => ({ readConnectedAssistants: jest.fn(), endConnectedAssistant: jest.fn() }));
jest.mock('@/mcp/ownButton', () => ({ ownButtonOpen: async () => false }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: async () => ({ success: false, error: 'x' }) }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ isValidChannelId: () => true }));
jest.mock('@/v3/offline/ConnectedOfflineWorkspace', () => ({ ConnectedOfflineWorkspace: () => null }));
jest.mock('@/v3/workspace/ConnectedWorkspace', () => ({ ConnectedWorkspace: () => null }));
jest.mock('@/v3/workspace/loadSongs', () => ({ loadWorkspaceSongs: async () => ({}) }));
jest.mock('@/v3/offline/OfflinePage', () => ({ OfflinePage: () => null }));
jest.mock('@/v3/home/loadHomeDay', () => ({ loadHomeDay: async () => ({ state: 'none' }) }));
jest.mock('@/v3/roster/loadRoster', () => ({ rosterFrame: () => ({}), loadRosterData: async () => ({}) }));
jest.mock('@/v3/home/HomeDayScreen', () => ({ HomeDayScreen: () => 'the real page' }));
jest.mock('@/v3/recovery/UpdatePrompt', () => ({ UpdatePrompt: () => null }));
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/v3/home/home-day.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/offline/offline.css', () => ({}));
jest.mock('@/v3/editor/editor.css', () => ({}));
jest.mock('@/v3/songs/key/key.css', () => ({}));
jest.mock('@/v3/bulk/bulk.css', () => ({}));
jest.mock('@/v3/sync/sync.css', () => ({}));

const mockSession = jest.mocked(getSession);
const mockRock = jest.mocked(rockResolveAccess);
const { renderToPipeableStream, renderToString } = jest.requireActual<typeof import('react-dom/server')>('react-dom/server.node');

const SESSION = { user: { name: 'Mara Santos', email: 'mara@example.test', email_verified: true, [ROCK_PERSON_ID_CLAIM]: 77 } };
const access = { campusIds: [1], connectLeaderGroupIds: [], regionalLeaderSections: [], clusterHeadSections: [], departmentHeadSections: [], runsheetCampuses: ['MNL'] };
const ALLOWED = { contact: { id: 77, fullName: 'Mara Santos', campusId: 1 }, rolesMap: {}, access, isMinistryTeamVolunteer: true };
const NOT_ON_A_TEAM = { ...ALLOWED, access: { ...access, runsheetCampuses: [] }, isMinistryTeamVolunteer: false };

/** Rock's answer, held back until the test gives it. */
function holdRock() {
  let answer!: (value: unknown) => void;
  let fail!: (error: Error) => void;
  mockRock.mockReturnValue(new Promise((resolve, reject) => { answer = resolve; fail = reject; }) as never);
  return { answer, fail };
}

/** Opens a page: `first` is what is sent before Rock answers, `all` everything once the stream ends. */
async function open(path: string, page: ReactNode) {
  mockPath = path;
  mockOpens += 1;
  const tree = await V3Layout({ children: page });
  let html = '';
  const out = new PassThrough();
  out.on('data', (chunk) => { html += chunk; });
  const all = new Promise<string>((resolve) => { out.on('end', () => resolve(html)); });
  await new Promise<void>((resolve, reject) => {
    const stream = renderToPipeableStream(<html><body>{tree}</body></html>, { onShellReady: () => { stream.pipe(out); resolve(); }, onShellError: reject, onError: () => undefined });
  });
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  return { first: html, all };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRail = '';
  mockSession.mockResolvedValue(SESSION as never);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('opening a V3 page', () => {
  it('sends the shell with nobody in it while Rock is asked, and the page only after the answer', async () => {
    const rock = holdRock();
    const { first, all } = await open('/', <HomePage />);
    expect(first).toContain('Signing in');
    expect(first).toContain('v3-hd-grid');
    expect(first).not.toMatch(/Mara|Santos|MS<|mara@|Manila|me\/photo|the real page|v3-count|v3-tab-live/);
    expect(readLiveNavigation).not.toHaveBeenCalled();
    rock.answer(ALLOWED);
    const rest = (await all).slice(first.length);
    expect(rest).toContain('the real page');
    expect(rest).toContain('Account: Mara Santos');
  });

  it('keeps the saved rail width in the skeleton and after the answer', async () => {
    mockRail = 'collapsed';
    const rock = holdRock();
    const { first, all } = await open('/', <HomePage />);
    expect(first).toContain('v3-shell v3-rail-min');
    rock.answer(ALLOWED);
    expect((await all).slice(first.length)).toContain('v3-shell v3-rail-min');
  });

  it.each([
    ['Home', '/', () => <HomePage />],
    ['the offline shell', '/offline', () => <OfflineShellPage />],
    ['a service', '/services/42', () => <ServicePage params={Promise.resolve({ channelId: '42' })} />],
  ])('%s asks for access once, shared by the layout and the page', async (_name, path, page) => {
    const rock = holdRock();
    const { all } = await open(path, page());
    rock.answer(ALLOWED);
    expect(await all).toContain('Account: Mara Santos');
    expect(mockRock).toHaveBeenCalledTimes(1);
    expect(mockSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Rock did not answer', (rock: ReturnType<typeof holdRock>) => rock.fail(new Error('down')), 'We could not check your access'],
    ['the person is on no team', (rock: ReturnType<typeof holdRock>) => rock.answer(NOT_ON_A_TEAM), 'No Runsheet Studio access'],
  ])('gives the sign-in screen with no shell around it when %s after the shell was sent', async (_name, settle, heading) => {
    const rock = holdRock();
    const { first, all } = await open('/', <p>the real page</p>);
    expect(first).toContain('v3-shell');
    settle(rock);
    const rest = (await all).slice(first.length);
    expect(rest).toContain(heading);
    expect(rest).not.toContain('the real page');
    expect(rest).not.toMatch(/class="v3-(shell|rail|tabbar)/);
  });

  it('gives a service opened from Home its Back to Home before Rock answers', async () => {
    const rock = holdRock();
    const { first, all } = await open('/services/42?from=home', <p>the real page</p>);
    expect(first).toMatch(/aria-label="Back to Home"/);
    rock.answer(ALLOWED);
    await all;
  });

  it('answers signed out with a redirect before anything is sent, without asking Rock', async () => {
    mockSession.mockResolvedValue(null as never);
    await expect(open('/services/42?view=Band', <p>secret</p>)).rejects.toThrow('NEXT_REDIRECT: /signin?returnTo=%2Fservices%2F42%3Fview%3DBand');
    expect(mockRock).not.toHaveBeenCalled();
  });

  describe('the /offline page itself, which Next runs beside the layout', () => {
    const page = () => {
      mockOpens += 1;
      return OfflineShellPage();
    };

    it.each([
      ['signed out', () => mockSession.mockResolvedValue(null as never)],
      ['with no access', () => mockRock.mockResolvedValue(NOT_ON_A_TEAM as never)],
      ['when the lookup failed', () => mockRock.mockRejectedValue(new Error('down'))],
    ])('never renders the marker %s', async (_name, given) => {
      given();
      await expect(page()).rejects.toThrow('NEXT_REDIRECT: /signin?returnTo=%2Foffline');
    });

    it('renders it for an allowed person', async () => {
      mockRock.mockResolvedValue(ALLOWED as never);
      expect(renderToString(await page())).toContain('data-v3-offline-shell');
    });
  });

  it('gives the offline shell marker to a signed-in person only, and never in the skeleton', async () => {
    const rock = holdRock();
    const { first, all } = await open('/offline', <OfflineShellPage />);
    expect(first).not.toContain('data-v3-offline-shell');
    rock.answer(ALLOWED);
    expect(await all).toContain('data-v3-offline-shell');
    mockSession.mockResolvedValue(null as never);
    await expect(open('/offline', <OfflineShellPage />)).rejects.toThrow('NEXT_REDIRECT: /signin?returnTo=%2Foffline');
    // What the worker's fetch gets by following that redirect, starting by itself or not.
    for (const autoStart of [true, false]) {
      expect(renderToString(<SignInScreen state="signedOut" returnTo="/offline" autoStart={autoStart} />)).not.toContain('data-v3-offline-shell');
    }
  });
});
