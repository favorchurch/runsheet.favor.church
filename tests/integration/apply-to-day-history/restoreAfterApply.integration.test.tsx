/**
 * @jest-environment jsdom
 */
/**
 * Apply to the day's other services, then take it back from version history: the real apply action,
 * the real VersionHistory sheet and its restore, over one in-memory Rock and store.
 */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorSession, fakeRock } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import {
  applyToFour,
  AUDIO,
  DELETE_OFFERING,
  FOUR,
  RENAME,
  removeFromSource,
  seedServices,
  titlesAtFour,
} from '@/server-actions/v3/store/__fixtures__/applyWorld';
import { configureMemoryStore } from '@/server-actions/v3/store/__fixtures__/memoryStore';
import { historyClient } from '@/v3/history/client';
import { VersionHistory } from '@/v3/history/VersionHistory';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('../../../src/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../../../src/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/internal/runsheetChannelList', () => ({
  fetchAllRunsheetChannels: jest.fn(async () => [
    ...jest.requireActual<any>('../../../src/server-actions/v3/plan/__fixtures__/fakeRock').fakeRock.channels.values(),
  ]),
}));

configure({ asyncUtilTimeout: 5000 });

const originalEnv = { ...process.env };
const originalFetch = global.fetch;
let store: ReturnType<typeof configureMemoryStore>;

beforeEach(() => {
  fakeDataCache.reset();
  seedServices();
  store = configureMemoryStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
  // jsdom has no AbortSignal.timeout; the store client asks for one.
  AbortSignal.timeout ??= () => new AbortController().signal;
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

/** The 4PM plan as the page would hand it to the sheet, read from the in-memory Rock. */
function planAtFour() {
  const fields = (id: number) =>
    Object.fromEntries(
      ['ACTIVITYTITLE', 'DURATION', 'AUDIO'].flatMap((key) => {
        const value = fakeRock.value(id, key);
        return value === undefined ? [] : [[key, value]];
      }),
    );
  return {
    channelId: FOUR,
    canEdit: true,
    loadedAt: new Date().toISOString(),
    columns: [{ key: 'AUDIO', name: 'Audio', kind: 'richText' as const }],
    activities: fakeRock.channelItems(FOUR).map((item) => ({ id: item.Id, titleText: item.Title, fields: fields(item.Id) })) as any,
  };
}

async function openConfirm() {
  const list = await screen.findByRole('list', { name: 'Versions' });
  const rows = within(list).getAllByRole('listitem');
  const oldest = rows[rows.length - 1];
  expect(oldest).toHaveTextContent('Before changes from 9AM');
  fireEvent.click(within(oldest).getByRole('button'));
  return screen.getByRole('dialog', { name: 'Restore this version?' });
}

describe('restoring the version from before an apply', () => {
  it('brings back the overwritten value, the old name and the deleted activity, from an empty history', async () => {
    expect(store.log).toEqual([]);
    removeFromSource();
    const outcomes = await applyToFour([AUDIO, RENAME, DELETE_OFFERING]);
    expect(outcomes.map((o) => o.status)).toEqual(['saved', 'saved', 'saved']);
    expect(titlesAtFour()).toEqual(['Welcome', 'Praise', 'Sermon']);

    const view = render(<VersionHistory open onClose={jest.fn()} plan={planAtFour()} client={historyClient} />);
    const confirm = await openConfirm();
    await waitFor(() => expect(confirm).toHaveTextContent('2 fields go back to how they were. 1 deleted activity comes back.'));
    expect(confirm).not.toHaveTextContent('moved or deleted activities');

    fireEvent.click(within(confirm).getByRole('button', { name: 'Restore version' }));
    expect(await screen.findByText(/Restored the version from .* 1 deleted activity came back\./)).toBeInTheDocument();
    expect(titlesAtFour()).toEqual(['Welcome', 'Worship', 'Offering', 'Sermon']);
    expect(fakeRock.value(101, 'AUDIO')).toBe('<p>Mics on</p>');
    expect(fakeRock.value(102, 'ACTIVITYTITLE')).toBe('<p>Worship</p>');

    // Opened again over the reloaded plan, the same version has nothing left to do and nothing skipped.
    view.unmount();
    render(<VersionHistory open onClose={jest.fn()} plan={planAtFour()} client={historyClient} />);
    const again = await openConfirm();
    await waitFor(() => expect(again).toHaveTextContent('The runsheet already matches this version.'));
    expect(again).not.toHaveTextContent('moved or deleted activities');
  });
});
