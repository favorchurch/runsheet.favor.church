/** @jest-environment jsdom */
import { render } from '@testing-library/react';
import type { EditorServices } from '@/v3/editor/types';
import { ConnectedWorkspace } from '../ConnectedWorkspace';
import { fixturePlan } from '../fixtures/data';

const mockSearchSongs = jest.fn();
let mockServices: EditorServices | undefined;

jest.mock('@/server-actions/rockSearchSongs', () => ({ rockSearchSongs: (...args: unknown[]) => mockSearchSongs(...args) }));
jest.mock('@/v3/offline/OfflineWorkspace', () => ({
  OfflineWorkspace: ({ services }: { services: EditorServices }) => {
    mockServices = services;
    return null;
  },
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));

function workspaceSongSearch(): NonNullable<EditorServices['searchSongs']> {
  mockServices = undefined;
  render(
    <ConnectedWorkspace
      plan={fixturePlan({ canEdit: true })}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
      identity={{ personId: 1, campus: 'MNL' }}
    />,
  );
  return mockServices!.searchSongs!;
}

beforeEach(() => jest.clearAllMocks());

it('forwards each song library key from rockSearchSongs to editor and Table search lists', async () => {
  mockSearchSongs.mockResolvedValue({
    success: true,
    songs: [
      { id: 11, rawTitle: 'Paper Lantern Road (Live)', cleanTitle: 'Paper Lantern Road', key: 'Ab' },
      { id: 12, rawTitle: 'Quiet Orchard Hymn', cleanTitle: 'Quiet Orchard Hymn' },
    ],
  });

  const result = await workspaceSongSearch()('Lantern');

  expect(mockSearchSongs).toHaveBeenCalledWith('Lantern');
  expect(result).toEqual([
    { id: 11, title: 'Paper Lantern Road', key: 'Ab' },
    { id: 12, title: 'Quiet Orchard Hymn' },
  ]);
  expect(result[1]).not.toHaveProperty('key');
});

it('throws the server error when rockSearchSongs fails', async () => {
  mockSearchSongs.mockResolvedValue({ success: false, songs: [], error: 'Song search failed.' });

  await expect(workspaceSongSearch()('Lantern')).rejects.toThrow('Song search failed.');
});
