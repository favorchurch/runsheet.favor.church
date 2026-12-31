/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { clearMedia, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { openDraftDevice } from '@/v3/draft/device/store';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createFakeIndexedDb } from '../__fixtures__/fakeIndexedDb';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

/*
 * Bulk edit on every width in the offline workspace the service route renders (A16): the switch is
 * in the workspace bar on a phone, and a cell typed offline is a change of the draft, kept on this device.
 */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;

async function setup(offline: boolean, canEdit = true) {
  const plan = fixturePlan({ canEdit });
  const server: OfflineServer = {
    saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: HISTORY })),
    actions: { ...fixtureActions(plan), refresh: jest.fn() },
    applyBatch: jest.fn(async () => ({ success: true, results: [] })),
    loadPlan: jest.fn(async () => plan),
  };
  const store = new OfflineStore(createMemoryArea());
  const device = await openDraftDevice(createFakeIndexedDb());
  const send = jest.fn();
  render(
    <OfflineWorkspace
      plan={plan}
      title="Sunday Service"
      sub="Sun 13 Dec · Manila"
      identity={MARA}
      server={server}
      store={store}
      draft={{ identity: MARA, device, send }}
      debounceMs={5}
      offline={offline}
    />,
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
  return { device, send, server };
}

const grid = () => screen.getByRole('table', { name: 'Table grid' });

beforeEach(() => {
  mockMedia({ touch: true });
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => clearMedia());

it('offers Bulk edit on a phone and opens the grid', async () => {
  await setup(false);
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(grid()).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cards' })).toBeInTheDocument();
});

it('marks a cell typed offline as changed, in the cell and the cell bar, and keeps it on this device', async () => {
  const { device, send, server } = await setup(true);
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const min = within(grid()).getByRole('textbox', { name: 'Duration, MC2' });
  act(() => min.focus());
  fireEvent.change(min, { target: { value: '7' } });
  await waitFor(async () => expect(Object.values((await device.load(MARA, 2291))?.draft.edits.cells ?? {})).toHaveLength(1));
  const cell = min.closest('td')!;
  expect(cell).toHaveClass('v3-dm-changed');
  expect(cell).toHaveTextContent('Changed');
  expect(screen.getByRole('toolbar', { name: 'Cell navigation' })).toHaveTextContent('Duration · Changed');
  expect(send).not.toHaveBeenCalled();
  expect(server.saveField).not.toHaveBeenCalled();
});

it('gives a view-only person a read-only table on the service route (#305)', async () => {
  await setup(false, false);
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const table = screen.getByRole('table', { name: 'Runsheet table' });
  expect(within(table).queryAllByRole('textbox')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cards' })).toBeInTheDocument();
});
