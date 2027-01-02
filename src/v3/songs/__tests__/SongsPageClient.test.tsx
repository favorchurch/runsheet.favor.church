/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppShell } from '@/v3/shell/AppShell';
import { resetReadAccessForTests } from '@/v3/shell/readAccess';
import { SongsPageClient } from '../SongsPageClient';

/*
 * Songs follows the access rules every page follows (issue 647): src/v3/arrival/__tests__/accessGate.test.tsx.
 * Over the real screen: only the server actions are stand-ins, and they answer with the access the test sets.
 */
let mockCanEdit = true;
let mockHold: Promise<void> | null = null;
const mockReads: string[] = [];
const mockAnswer = (what: string, answer: () => unknown) => async () => {
  mockReads.push(what);
  await mockHold;
  return answer();
};
const mockData = () => jest.requireActual('../fixtures/data');
jest.mock('next/navigation', () => ({
  usePathname: () => '/songs',
  useRouter: () => ({ refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
jest.mock('@/v3/offline/store', () => ({
  ...jest.requireActual('@/v3/offline/store'),
  getOfflineStore: () => new Promise(() => undefined),
}));
jest.mock('@/server-actions/v3/songs/readSongsPage', () => ({
  readSongsPage: (query: object) => mockAnswer('page', () => mockData().fixturePage(mockCanEdit, query))(),
}));
jest.mock('@/server-actions/v3/songs/readArtistsPage', () => ({
  readArtistsPage: (query: object) => mockAnswer('artists', () => mockData().fixtureArtists(query))(),
}));
jest.mock('@/server-actions/v3/songs/checkSongTitle', () => ({ checkSongTitle: async () => ({ ok: true }) }));
jest.mock('@/server-actions/v3/songs/readSong', () => ({
  readSong: (id: number) => mockAnswer('song', () => ({ ok: true, canEdit: mockCanEdit, song: mockData().fixtureSong(id, mockCanEdit) }))(),
}));
jest.mock('@/server-actions/v3/songs/readSongForm', () => ({
  readSongForm: (id: number) => mockAnswer('form', () => ({ ok: true, form: mockData().fixtureForm(id) }))(),
}));
jest.mock('@/server-actions/v3/songs/readSongUsage', () => ({
  readPageUsage: (ids: number[]) => mockAnswer('usage', () => mockData().fixturePageUsage(ids))(),
  readSongHistory: (id: number) => mockAnswer('history', () => ({ ok: true, history: mockData().fixtureHistory(id) }))(),
}));
jest.mock('@/server-actions/v3/songs/saveSong', () => ({
  saveSong: async () => ({ ok: false, error: 'Only runsheet editors can change songs.' }),
  addSong: jest.fn(),
}));

const at = (n: number) => new Date(Date.UTC(2027, 0, 1) + n * 1000).toISOString();
const page = (stamp: string, read: number, layout = { stamp, read }) => (
  <div className="v3">
    <AppShell
      user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }}
      confirmed={{ personId: layout.stamp.startsWith('rina') ? 4021 : 5150, campuses: ['MNL'], accessStamp: layout.stamp }}
      readAt={at(layout.read)}
    >
      <SongsPageClient stamp={stamp} readAt={at(read)} />
    </AppShell>
  </div>
);

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
async function show(first: ReturnType<typeof page>) {
  const view = render(first);
  await settle();
  return async (next: ReturnType<typeof page>) => {
    view.rerender(next);
    await settle();
  };
}
/** Holds every answer until the returned function is called. */
function hold() {
  let release = () => undefined as void;
  mockHold = new Promise((resolve) => (release = resolve));
  return async () => {
    mockHold = null;
    release();
    await settle();
  };
}
const asked = (what: string) => mockReads.filter((read) => read === what).length;
const listed = () => document.querySelectorAll('.sg-tbl .sg-t').length;

beforeEach(() => {
  resetReadAccessForTests();
  mockReads.length = 0;
  mockCanEdit = true;
  mockHold = null;
  window.history.replaceState(null, '', '/songs');
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo;
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => null })) as unknown as typeof fetch;
});
afterEach(cleanup);

it('keeps the list through a refresh with the same access, and reads nothing again', async () => {
  const next = await show(page('rina.all', 1));
  expect(listed()).toBe(35);
  await next(page('rina.all', 2));
  expect(listed()).toBe(35);
  expect(asked('page')).toBe(1);
});

it('reads everything again when the access of the same person changed, and drops at once what only the earlier one gave', async () => {
  window.history.replaceState(null, '', '/songs?song=1001');
  const next = await show(page('rina.all', 1));
  fireEvent.click(screen.getByRole('button', { name: /^Sung 11 times/ }));
  await settle();
  expect(document.querySelector('.sg-uses')).not.toBeNull();
  expect(screen.getAllByText('Double').length).toBeGreaterThan(0);
  const release = hold();
  mockCanEdit = false;
  await next(page('rina.less', 2));
  expect(document.querySelector('.sg-uses')).toBeNull();
  expect(screen.queryByText('Double')).toBeNull();
  expect(screen.queryByText(/^Sung 11 times/)).toBeNull();
  expect(listed()).toBe(35);
  await release();
  expect(asked('page')).toBe(2);
  expect(asked('usage')).toBe(2);
  expect(asked('history')).toBe(2);
  expect(screen.queryByRole('button', { name: /^(New song|Edit|Missing|Archived)$/ })).toBeNull();
});

it('shows no archived song of the earlier access while the list is read again', async () => {
  window.history.replaceState(null, '', '/songs?archived=1');
  const next = await show(page('rina.all', 1));
  expect(listed()).toBe(3);
  const release = hold();
  mockCanEdit = false;
  await next(page('rina.less', 2));
  expect(listed()).toBe(0);
  expect(screen.getByRole('status', { name: 'Loading songs' })).toBeInTheDocument();
  await release();
  expect(listed()).toBe(35);
});

it('keeps the open song, its place and a playing video when the access changes, also while the page is refused', async () => {
  window.history.replaceState(null, '', '/songs?song=1001');
  const next = await show(page('rina.all', 1));
  await screen.findByTitle('All My Days on YouTube');
  const video = document.querySelector('.sg-pane iframe');
  const body = document.querySelector('.sg-pane .sg-body')!;
  body.scrollTop = 300;
  const release = hold();
  // The layout is read with the new access first: the page's own read is refused until it comes.
  await next(page('rina.all', 1, { stamp: 'rina.less', read: 5 }));
  expect(document.querySelector('.sg-pane iframe')).toBe(video);
  await next(page('rina.less', 6, { stamp: 'rina.less', read: 5 }));
  await release();
  expect(document.querySelector('.sg-pane iframe')).toBe(video);
  expect(document.querySelector('.sg-pane .sg-body')).toBe(body);
  expect(body.scrollTop).toBe(300);
  expect(asked('page')).toBe(2);
});

it('keeps what was typed when the person may not edit any more, and the save says so', async () => {
  window.history.replaceState(null, '', '/songs?song=1001&edit=1');
  const next = await show(page('rina.all', 1));
  fireEvent.change(screen.getByLabelText('Songwriter'), { target: { value: 'Someone' } });
  mockCanEdit = false;
  await next(page('rina.all', 1, { stamp: 'rina.less', read: 5 }));
  await next(page('rina.less', 6, { stamp: 'rina.less', read: 5 }));
  expect(screen.getByLabelText('Songwriter')).toHaveValue('Someone');
  expect(screen.queryByRole('button', { name: 'New song' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('Only runsheet editors can change songs. What you typed is kept.');
});

it('closes an untouched form of a person who may not edit any more', async () => {
  window.history.replaceState(null, '', '/songs?song=1001&edit=1');
  const next = await show(page('rina.all', 1));
  expect(screen.getByLabelText('Songwriter')).toBeInTheDocument();
  mockCanEdit = false;
  await next(page('rina.less', 2));
  expect(screen.queryByLabelText('Songwriter')).toBeNull();
  expect(document.querySelector('.sg-facts')).not.toBeNull();
});

it('shows no songs under the name of an earlier person once the page was read for another', async () => {
  const next = await show(page('rina.all', 1));
  await next(page('bea.all', 2, { stamp: 'rina.all', read: 1 }));
  expect(listed()).toBe(0);
  expect(asked('page')).toBe(1);
});

it('shows the loading shapes, with the Find line, for a first read with earlier access than the newest one', async () => {
  const next = await show(page('rina.less', 5));
  cleanup();
  mockReads.length = 0;
  void next;
  render(page('rina.all', 1, { stamp: 'rina.less', read: 5 }));
  await settle();
  expect(listed()).toBe(0);
  expect(mockReads).toEqual([]);
  expect(screen.getByRole('searchbox', { name: 'Find songs' })).toBeDisabled();
  expect(screen.getByRole('status', { name: 'Loading songs' })).toBeInTheDocument();
});
