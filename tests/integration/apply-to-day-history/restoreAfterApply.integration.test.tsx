/**
 * @jest-environment jsdom
 */
/**
 * Apply to the day's other services, then take it back from version history: the real apply action,
 * the real VersionHistory sheet and its restore, over one in-memory Rock and store.
 */
import '@testing-library/jest-dom';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorSession, fakeRock } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import {
  applyToFour,
  AUDIO,
  copiesAtFour,
  DELETE_OFFERING,
  DELETE_SERMON,
  FOUR,
  RENAME,
  removeFromSource,
  seedServices,
  titlesAtFour,
} from './applyWorld';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { configureMemoryStore } from './memoryStore';
import { historyClient } from '@/v3/history/client';
import { groupVersions } from '@/v3/history/model';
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
const originalDelete = fakeRock.del;
const originalPost = fakeRock.post;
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
  fakeRock.del = originalDelete;
  fakeRock.post = originalPost;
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
    expect(await screen.findByText(/Restored the version from .* 1 deleted activity came back: “Offering”\./)).toBeInTheDocument();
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

const newest = () => Math.max(...store.log.map((row) => row.revision));
const newestPoint = () => Math.max(...store.log.filter((row) => row.field_key === 'apply-point').map((row) => row.revision));

async function save(itemId: number, field: string, baseValue: string, value: string) {
  expect(await saveField({ channelId: FOUR, itemId, field, baseValue, value })).toMatchObject({ status: 'saved' });
}

/** Opens the version saved as `revision` in the sheet; returns the confirm dialog's words once it has counted. */
async function openVersion(revision: number) {
  const view = render(<VersionHistory open onClose={jest.fn()} plan={planAtFour()} client={historyClient} />);
  const list = await screen.findByRole('list', { name: 'Versions' });
  const { entries } = await historyClient.listChanges(FOUR);
  const index = groupVersions(entries!).findIndex((version) => version.revision === revision);
  fireEvent.click(within(within(list).getAllByRole('listitem')[index]).getByRole('button'));
  const dialog = screen.getByRole('dialog', { name: 'Restore this version?' });
  await waitFor(() => expect(dialog).not.toHaveTextContent('Checking for deleted activities'));
  return { view, dialog, words: dialog.textContent ?? '' };
}

/** Restores the version saved as `revision`, as pressing the two buttons would. */
async function restoreVersion(revision: number) {
  const { view, dialog, words } = await openVersion(revision);
  const button = within(dialog).getByRole('button', { name: 'Restore version' });
  if (!button.hasAttribute('disabled')) {
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Restore this version?' })).not.toBeInTheDocument());
  }
  view.unmount();
  return words;
}

const onlyCopy = (title: string) => {
  expect(copiesAtFour(title)).toHaveLength(1);
  return copiesAtFour(title)[0].Id;
};

function addAtTop() {
  fakeRock.addItem(FOUR, 105, 0, { ACTIVITYTITLE: '<p>Countdown</p>', DURATION: '1' }, 'Countdown');
}

describe('restoring again after a restore', () => {
  it('gives the recreated activity the values of a later version chosen next', async () => {
    await save(104, 'DESCRIPTION', '<p>Buckets</p>', '<p>Bags</p>');
    const early = newest();
    await save(104, 'DURATION', '4', '10');
    const later = newest();
    await applyToFour([DELETE_OFFERING]);

    await restoreVersion(early);
    expect(fakeRock.value(onlyCopy('Offering'), 'DURATION')).toBe('4');
    await restoreVersion(later);
    expect(fakeRock.value(onlyCopy('Offering'), 'DURATION')).toBe('10');
  });

  it('makes one copy however restores and applies of the same activity are mixed', async () => {
    await applyToFour([DELETE_OFFERING]);
    const first = newestPoint();
    await restoreVersion(first);
    const between = newest();
    await applyToFour([DELETE_OFFERING]);
    expect(copiesAtFour('Offering')).toHaveLength(0);

    await restoreVersion(first);
    onlyCopy('Offering');
    await restoreVersion(between);
    onlyCopy('Offering');
  });
});

describe('where recreated activities go, and which deletes count', () => {
  it('keeps each below the one it followed, though something was added above since', async () => {
    removeFromSource(3);
    await applyToFour([DELETE_OFFERING, DELETE_SERMON]);
    const point = newestPoint();
    addAtTop();
    await restoreVersion(point);
    expect(titlesAtFour()).toEqual(['Countdown', 'Welcome', 'Worship', 'Offering', 'Sermon']);
  });

  it('keeps the place below an activity an earlier, partly failed restore brought back', async () => {
    removeFromSource(3);
    await applyToFour([DELETE_OFFERING, DELETE_SERMON]);
    const point = newestPoint();
    fakeRock.post = async (url, body: any) => {
      if (url === '/ContentChannelItems' && body.Title === 'Sermon') throw new Error('Rock API error: 500');
      return originalPost(url, body);
    };
    await restoreVersion(point);
    fakeRock.post = originalPost;
    addAtTop();
    await restoreVersion(point);
    expect(titlesAtFour()).toEqual(['Countdown', 'Welcome', 'Worship', 'Offering', 'Sermon']);
  });

  it('undoes the latest of two applies first', async () => {
    await applyToFour([DELETE_OFFERING]);
    const first = newestPoint();
    removeFromSource(3);
    await applyToFour([DELETE_SERMON]);
    await restoreVersion(first);
    expect(titlesAtFour()).toEqual(['Welcome', 'Worship', 'Offering', 'Sermon']);
  });

  it('counts a delete for the apply that made it, not an earlier one that left the activity', async () => {
    removeFromSource(3);
    fakeRock.del = async () => {
      throw new Error('Rock API error: 500');
    };
    await applyToFour([DELETE_SERMON]);
    fakeRock.del = originalDelete;
    await save(103, 'DURATION', '35', '40');
    store.clock.offsetMs = 10 * 60_000;
    await applyToFour([DELETE_SERMON]);
    expect(copiesAtFour('Sermon')).toHaveLength(0);

    await restoreVersion(newestPoint());
    expect(fakeRock.value(onlyCopy('Sermon'), 'DURATION')).toBe('40');
  });

  it('leaves a delete the log missed to versions from before it', async () => {
    store.faults.append = (entries) => entries.some((e) => e.field_key === 'activity');
    await applyToFour([DELETE_OFFERING]);
    delete store.faults.append;
    const point = newestPoint();
    await save(101, 'AUDIO', '<p>Mics on</p>', '<p>Handheld</p>');
    const afterDelete = newest();
    await save(101, 'DURATION', '5', '7');

    const words = (await openVersion(afterDelete)).words;
    expect(words).toContain('1 field goes back');
    expect(words).not.toContain('deleted activity');
    cleanup();
    // The sheet does not ask for this version; the server still has to refuse it on its own.
    const { previewAppliedDeletes } = historyClient as Record<string, any>;
    expect(await previewAppliedDeletes(FOUR, afterDelete)).toEqual({ success: true, comingBack: [], back: {} });
    await restoreVersion(point);
    onlyCopy('Offering');
  });
});

describe('a blank an apply filled in', () => {
  it('stays filled while the rest of the apply is taken back', async () => {
    fakeRock.setValue(101, 'DURATION', '');
    await applyToFour([{ id: 'duration', kind: 'field', itemId: 1, field: 'DURATION', before: '5', after: '7' }, AUDIO]);
    expect(fakeRock.value(101, 'DURATION')).toBe('7');

    const words = await restoreVersion(newestPoint());
    expect(words).toContain('1 field goes back to how they were.');
    expect(words).toContain('1 field that was blank keeps what it holds now.');
    expect(fakeRock.value(101, 'AUDIO')).toBe('<p>Mics on</p>');
    expect(fakeRock.value(101, 'DURATION')).toBe('7');

    const again = await openVersion(newestPoint());
    expect(again.words).toContain('1 field that was blank keeps what it holds now.');
    expect(again.words).not.toContain('already matches');
  });
});
