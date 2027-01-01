/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { AppShell } from '@/v3/shell/AppShell';
import { resetReadAccessForTests } from '@/v3/shell/readAccess';
import { SongsPageClient } from '../SongsPageClient';

/* Songs follows the access rules every page follows (issue 647): src/v3/arrival/__tests__/accessGate.test.tsx. */
const mockStarted = jest.fn();
jest.mock('next/navigation', () => ({ usePathname: () => '/songs', useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock('@/v3/offline/store', () => ({
  ...jest.requireActual('@/v3/offline/store'),
  getOfflineStore: () => new Promise(() => undefined),
}));
jest.mock('@/server-actions/v3/songs/readLibrary', () => ({ readLibrary: jest.fn() }));
jest.mock('@/server-actions/v3/songs/readLibraryWords', () => ({ readLibraryWords: jest.fn() }));
jest.mock('@/server-actions/v3/songs/readSong', () => ({ readSong: jest.fn() }));
jest.mock('@/server-actions/v3/songs/readSongUsage', () => ({ readSongUsage: jest.fn(), readSongHistory: jest.fn() }));
jest.mock('../SongsScreen', () => ({
  SongsScreen: function MockSongs() {
    useEffect(() => void mockStarted(), []);
    return <p>The song library</p>;
  },
}));

const at = (n: number) => new Date(Date.UTC(2027, 0, 1) + n * 1000).toISOString();
const page = (stamp: string, read: number, layout = { stamp, read }) => (
  <AppShell
    user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }}
    confirmed={{ personId: layout.stamp.startsWith('rina') ? 4021 : 5150, campuses: ['MNL'], accessStamp: layout.stamp }}
    readAt={at(layout.read)}
  >
    <SongsPageClient stamp={stamp} readAt={at(read)} />
  </AppShell>
);

async function show(...reads: Array<ReturnType<typeof page>>) {
  const view = render(reads[0]);
  await act(async () => undefined);
  for (const read of reads.slice(1)) {
    view.rerender(read);
    await act(async () => undefined);
  }
}

beforeEach(() => {
  resetReadAccessForTests();
  mockStarted.mockReset();
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => null })) as unknown as typeof fetch;
});

it('keeps the library through a refresh with the same access', async () => {
  await show(page('rina.all', 1), page('rina.all', 2));
  expect(screen.getByText('The song library')).toBeInTheDocument();
  expect(mockStarted).toHaveBeenCalledTimes(1);
});

it('reads everything again when the access of the same person changed', async () => {
  await show(page('rina.all', 1), page('rina.less', 2));
  expect(screen.getByText('The song library')).toBeInTheDocument();
  expect(mockStarted).toHaveBeenCalledTimes(2);
});

it('shows no songs under the name of an earlier person once the page was read for another', async () => {
  await show(page('rina.all', 1), page('bea.all', 2, { stamp: 'rina.all', read: 1 }));
  expect(screen.queryByText('The song library')).not.toBeInTheDocument();
  expect(mockStarted).toHaveBeenCalledTimes(1);
});

it('shows no page read with earlier access than the newest read', async () => {
  await show(page('rina.less', 5), page('rina.all', 1, { stamp: 'rina.less', read: 5 }));
  expect(screen.queryByText('The song library')).not.toBeInTheDocument();
});
