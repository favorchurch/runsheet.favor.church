/**
 * @jest-environment jsdom
 */
/**
 * Runsheet 542: one Save from the real screens through the real server code, over the in-memory Rock and version
 * store: one version, and one Apply offer.
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { loadStyles } from '@/v3/editor/useStyledLayout';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { listApplyTargets } from '@/server-actions/v3/apply/listApplyTargets';
import { editor, field, press, type } from '@/v3/workspace/__fixtures__/cardsDraft';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { ada, rock, seed, signIn, titles, versions, SERVICE } from '../save-cancel-542/server/world';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../save-cancel-542/server/world').rockFetchMock);
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/internal/runsheetChannelList', () => ({
  fetchAllRunsheetChannels: jest.fn(async () => [...jest.requireActual<any>('../save-cancel-542/server/world').rock.channels.values()]),
}));
jest.mock('@/server-actions/v3/apply/listApplyTargets', () => ({
  listApplyTargets: jest.fn(jest.requireActual<any>('@/server-actions/v3/apply/listApplyTargets').listApplyTargets),
}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/20',
}));

configure({ asyncUtilTimeout: 5000 });

const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const DAY = 'March 7, 2027';
const OTHER = 30;

// As after a moment on the page: the Table then shows at the press (issue 545).
beforeAll(() => loadStyles());

beforeEach(() => {
  seed();
  // Far enough ahead that the service is never running or past, with a second service on its day.
  rock.channels.get(SERVICE)!.Name = `MNL Sunday Service // ${DAY} // 11AM`;
  rock.seed(OTHER, `MNL Sunday Service // ${DAY} // 4PM`);
  signIn(ada);
  jest.mocked(listApplyTargets).mockClear();
  window.history.replaceState(null, '', '/services/20');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  // jsdom has no AbortSignal.timeout; the store client asks for one.
  AbortSignal.timeout ??= () => new AbortController().signal;
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

async function open() {
  const read = await getServicePlan(SERVICE);
  if (!read.success) throw new Error(read.error);
  render(
    <ConnectedWorkspace
      plan={read.plan}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2027-03-07', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
    />,
  );
}

const offers = () => [...document.querySelectorAll('.v3-ap-line')];
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

// ---- the Table ----
const grid = () => screen.getByRole('table', { name: 'Table grid' });
const rowNamed = (name: string) => [...grid().querySelectorAll<HTMLElement>('tbody tr[data-row]')].find((tr) => tr.querySelector('textarea')!.value === name)!;
const titleCell = (name: string) => rowNamed(name).querySelector<HTMLElement>('th')!;
function typeCell(box: HTMLElement, value: string) {
  const cell = box.closest<HTMLElement>('td, th')!;
  act(() => cell.focus());
  fireEvent.keyDown(cell, { key: 'F2' });
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: 'Enter' });
}
function rowAction(name: string, action: string) {
  fireEvent.contextMenu(titleCell(name));
  fireEvent.click(screen.getByRole('button', { name: action }));
}

it('stores six Table changes as one version, and offers them to the other service once', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));

  typeCell(within(grid()).getByRole('textbox', { name: 'Duration, Countdown' }), '12');
  typeCell(within(grid()).getByRole('textbox', { name: 'Duration, Message' }), '40');
  typeCell(titleCell('The Joy').querySelector('textarea')!, 'Joy');
  rowAction('Angels Medley', 'Move down');
  rowAction('Slow one', 'Delete activity');
  fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Activity' }));
  await settle();
  expect(document.querySelector('.v3-dbar-msg')).toHaveTextContent('6 changes not saved');
  expect(rock.writes()).toEqual([]);
  expect(versions).toEqual([]);

  await act(async () => {
    fireEvent.click(within(document.querySelector<HTMLElement>('.v3-dbar')!).getByRole('button', { name: 'Save' }));
  });
  await waitFor(() => expect(document.querySelector('.v3-dbar-msg')).toHaveTextContent('Saved'));

  expect(versions).toHaveLength(1);
  expect(titles()).toEqual(['Countdown', 'Fast Songs', 'Joy', 'Angels Medley', 'Slow Songs', 'Extras', 'Message', 'New activity']);
  await waitFor(() => expect(offers()).toHaveLength(1));
  expect(offers()[0]).toHaveTextContent('4PM');
  await settle();
  expect(offers()).toHaveLength(1);
  expect(listApplyTargets).toHaveBeenCalledTimes(1);
});

it('stores a new activity from Cards as one version; Apply lists no added row, so it offers nothing', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Activity' }));
  type('Title', 'Prayer');
  expect(field('Title')).toHaveValue('Prayer');
  await settle();
  expect(rock.writes()).toEqual([]);
  expect(versions).toEqual([]);

  await act(async () => {
    press('Save');
  });
  await waitFor(() => expect(editor()).toBeNull());

  expect(versions).toHaveLength(1);
  expect(titles().filter((title) => title === 'Prayer')).toHaveLength(1);
  await settle();
  expect(offers()).toEqual([]);
  expect(listApplyTargets).not.toHaveBeenCalled();
});

// In the Table: Cards cannot hold both, since Add activity and another row's Edit each ask about the open draft first.
it('stores a new activity and a changed one as one version, with one offer that lists only the change', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Activity' }));
  typeCell(titleCell('Message').querySelector('textarea')!, 'Response');
  await settle();
  expect(document.querySelector('.v3-dbar-msg')).toHaveTextContent('2 changes not saved');
  expect(versions).toEqual([]);

  await act(async () => {
    fireEvent.click(within(document.querySelector<HTMLElement>('.v3-dbar')!).getByRole('button', { name: 'Save' }));
  });
  await waitFor(() => expect(offers()).toHaveLength(1));
  expect(versions).toHaveLength(1);
  expect(listApplyTargets).toHaveBeenCalledTimes(1);

  fireEvent.click(within(offers()[0] as HTMLElement).getByRole('button', { name: 'Review' }));
  await waitFor(() => expect(document.body).toHaveTextContent('Rename Message to Response'));
  expect(document.body).toHaveTextContent('1 added activity not listed.');
});
