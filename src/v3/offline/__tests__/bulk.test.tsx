/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { clearMedia, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

/*
 * Bulk edit on every width in the offline workspace the service route renders (A16): the switch is
 * in the workspace bar on a phone, and a cell typed offline says it is on this device only.
 */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;

function setup(offline: boolean, canEdit = true) {
  const plan = fixturePlan({ canEdit });
  const server: OfflineServer = {
    saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: HISTORY })),
    actions: { ...fixtureActions(plan), refresh: jest.fn() },
    applyBatch: jest.fn(async () => ({ success: true, results: [] })),
    loadPlan: jest.fn(async () => plan),
  };
  const store = new OfflineStore(createMemoryArea());
  render(
    <OfflineWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec · Manila" identity={MARA} server={server} store={store} debounceMs={5} offline={offline} />,
  );
  return { store };
}

const grid = () => screen.getByRole('table', { name: 'Bulk edit grid' });

beforeEach(() => {
  mockMedia({ touch: true });
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => clearMedia());

it('offers Bulk edit on a phone and opens the grid', () => {
  setup(false);
  fireEvent.click(screen.getByRole('button', { name: 'Bulk edit' }));
  expect(grid()).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Timeline' })).toBeInTheDocument();
});

it('marks a cell typed offline as on this device only, in the cell and the cell bar', async () => {
  const { store } = setup(true);
  fireEvent.click(screen.getByRole('button', { name: 'Bulk edit' }));
  const min = within(grid()).getByRole('textbox', { name: 'Duration in minutes, MC2' });
  act(() => min.focus());
  fireEvent.change(min, { target: { value: '7' } });
  await waitFor(async () => expect((await store.loadDraft(MARA, 2291))?.fields).toHaveLength(1));
  const cell = min.closest('td')!;
  expect(cell).toHaveClass('v3-bk-pend');
  expect(cell).toHaveTextContent('On this device only');
  expect(screen.getByRole('toolbar', { name: 'Cell navigation' })).toHaveTextContent('Duration · On this device only');
});

it('gives a view-only person a read-only table on the service route (#305)', () => {
  setup(false, false);
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const table = screen.getByRole('table', { name: 'Runsheet table' });
  expect(within(table).queryAllByRole('textbox')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Timeline' })).toBeInTheDocument();
});
