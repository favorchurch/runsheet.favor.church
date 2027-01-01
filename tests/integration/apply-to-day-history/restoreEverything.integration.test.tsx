/**
 * @jest-environment jsdom
 */
/**
 * Restoring puts back everything it can (#496, #487): the real plan read, the real VersionHistory
 * sheet and the real server actions, over one in-memory Rock and store. All data is made up.
 */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { editorSession, fakeRock } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { historyClient } from '@/v3/history/client';
import { groupVersions } from '@/v3/history/model';
import { VersionHistory } from '@/v3/history/VersionHistory';
import { applyToFour, copiesAtFour, DELETE_OFFERING, FOUR, seedServices } from './applyWorld';
import { configureMemoryStore } from './memoryStore';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('../../../src/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('../../../src/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/internal/rockPreacherNotesAttribute', () => ({ getPreacherNotesAttributeValue: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/internal/rosterCache', () => ({
  readSharedRosterAssignments: jest.fn(async () => ({ success: false, rockManaged: false, linked: false, roles: [] })),
}));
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

const newest = () => Math.max(...store.log.map((row) => row.revision));

async function save(itemId: number, field: string, baseValue: string, value: string) {
  expect(await saveField({ channelId: FOUR, itemId, field, baseValue, value })).toMatchObject({ status: 'saved' });
}

async function loadPlan(): Promise<ServicePlan> {
  // Later than every change already logged, as a reload of the page is.
  await new Promise((resolve) => setTimeout(resolve, 2));
  fakeDataCache.reset();
  const result = await getServicePlan(FOUR);
  if (!result.success) throw new Error(result.error);
  return result.plan;
}

/** Opens the version saved as `revision` over a freshly loaded plan, once it has counted. */
async function openVersion(revision: number) {
  const plan = await loadPlan();
  const view = render(<VersionHistory open onClose={jest.fn()} plan={plan} client={historyClient} />);
  const list = await screen.findByRole('list', { name: 'Versions' });
  const { entries } = await historyClient.listChanges(FOUR);
  const index = groupVersions(entries!, plan).findIndex((version) => version.revision === revision);
  fireEvent.click(within(within(list).getAllByRole('listitem')[index]).getByRole('button'));
  const dialog = screen.getByRole('dialog', { name: 'Restore this version?' });
  await waitFor(() => expect(dialog).not.toHaveTextContent('Checking for deleted activities'));
  return { view, dialog };
}

/** Presses Restore version and returns what the sheet then says. */
async function press(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Restore version' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Restore this version?' })).not.toBeInTheDocument());
  const sheet = screen.getByRole('dialog', { name: 'Version history' });
  return sheet.querySelector('.v3-note')?.textContent ?? '';
}

async function restoreVersion(revision: number) {
  const { view, dialog } = await openVersion(revision);
  const words = await press(dialog);
  view.unmount();
  return words;
}

describe('a music activity that had no song picked (#496)', () => {
  it('goes back to "0", then matches, and the version before that restore puts the song back', async () => {
    fakeRock.setValue(102, 'SONGITEMID', '0');
    await save(101, 'DURATION', '5', '6');
    const before = newest();
    await save(102, 'SONGITEMID', '0', '555');
    await save(103, 'DURATION', '35', '40');
    const picked = newest();

    const words = await restoreVersion(before);
    expect(words).toContain('Restored the version from');
    expect(fakeRock.value(102, 'SONGITEMID')).toBe('0');
    expect(fakeRock.value(103, 'DURATION')).toBe('35');

    const again = await openVersion(before);
    expect(again.dialog).toHaveTextContent('The runsheet already matches this version.');
    expect(within(again.dialog).getByRole('button', { name: 'Restore version' })).toBeDisabled();
    again.view.unmount();

    const back = await restoreVersion(picked);
    expect(back).toContain('Restored the version from');
    expect(fakeRock.value(102, 'SONGITEMID')).toBe('555');
  });
});

describe('music switched off in the classic editor after a restore wrote "0"', () => {
  it('leaves it and names it once, and the next restore from the same sheet puts the song back', async () => {
    fakeRock.setValue(102, 'SONGITEMID', '0');
    await save(101, 'DURATION', '5', '6');
    const before = newest();
    await save(102, 'SONGITEMID', '0', '555');
    await save(103, 'DURATION', '35', '40');
    const picked = newest();
    await restoreVersion(before);
    // The classic editor's switch: Rock changes, and version history logs nothing.
    fakeRock.setValue(102, 'SONGITEMID', '');

    const { dialog } = await openVersion(picked);
    const words = await press(dialog);
    expect(words).toContain('Changed again while restoring and left as it is');
    expect(fakeRock.value(102, 'SONGITEMID')).toBe('');

    // The sheet read the list again, since the duration was restored.
    const plan = await loadPlan();
    const { entries } = await historyClient.listChanges(FOUR);
    const versions = groupVersions(entries!, plan);
    const index = versions.findIndex((version) => version.revision === picked);
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Versions' })).getAllByRole('listitem')).toHaveLength(versions.length));
    const rows = within(screen.getByRole('list', { name: 'Versions' })).getAllByRole('listitem');
    fireEvent.click(within(rows[index]).getByRole('button'));
    const second = screen.getByRole('dialog', { name: 'Restore this version?' });
    await waitFor(() => expect(within(second).getByRole('button', { name: 'Restore version' })).toBeEnabled());
    await press(second);

    expect(fakeRock.value(102, 'SONGITEMID')).toBe('555');
  });
});

describe('a restore with a value the app refuses (#487)', () => {
  /** An apply deletes the offering, then two durations change: one from a value no save accepts. */
  async function seedRefused() {
    fakeRock.setValue(101, 'DURATION', '2000');
    await applyToFour([DELETE_OFFERING]);
    const point = Math.max(...store.log.filter((row) => row.field_key === 'apply-point').map((row) => row.revision));
    await save(101, 'DURATION', '2000', '10');
    await save(103, 'DURATION', '35', '40');
    return point;
  }

  it('keeps the other field and the deleted activity coming back, and names all three', async () => {
    const point = await seedRefused();

    const words = await restoreVersion(point);

    expect(fakeRock.value(101, 'DURATION')).toBe('10');
    expect(fakeRock.value(103, 'DURATION')).toBe('35');
    expect(copiesAtFour('Offering')).toHaveLength(1);
    expect(words).toContain('1 of 2 fields were restored.');
    expect(words).toContain('Duration on “Welcome”: the old value cannot be saved');
    expect(words).toContain('Offering');
  });

  it('leaves exactly one copy of the activity when run again from the reopened sheet', async () => {
    const point = await seedRefused();

    await restoreVersion(point);
    const words = await restoreVersion(point);

    expect(words).toContain('Duration on “Welcome”');
    expect(copiesAtFour('Offering')).toHaveLength(1);
  });

  it('leaves a value changed after the version was opened, names it and restores the rest', async () => {
    await save(101, 'DURATION', '5', '6');
    const before = newest();
    await save(101, 'AUDIO', '<p>Mics on</p>', '<p>Handheld</p>');
    await save(103, 'DURATION', '35', '40');

    const { view, dialog } = await openVersion(before);
    fakeRock.setValue(103, 'DURATION', '50');
    const words = await press(dialog);
    view.unmount();

    expect(fakeRock.value(103, 'DURATION')).toBe('50');
    expect(fakeRock.value(101, 'AUDIO')).toBe('<p>Mics on</p>');
    expect(words).toContain('1 of 2 fields were restored.');
    expect(words).toMatch(/Changed again while restoring and left as it is.*Duration on “Sermon”/);
  });
});
