/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

/*
 * Issue 307: the Timeline's Undo and Redo write fields through the offline-capable host the service route
 * renders, on the live engine and on the device.
 */

// A loaded runner can take past the 1 s default for debounced saves to settle.
configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;

function setup(offline: boolean) {
  const plan = fixturePlan({ canEdit: true });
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
  return { server, store };
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const row = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M \\d+ min ${title}`) });
const titleBox = () => within(screen.getByRole('region', { name: 'Edit activity' })).getByLabelText('Title');

function retitleSermon(title: string) {
  fireEvent.click(row('Sermon'));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  act(() => titleBox().focus());
  fireEvent.change(titleBox(), { target: { value: title } });
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
}

const press = async (name: 'Undo' | 'Redo') => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
};

beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

it('takes a field edit back and puts it back through the live save', async () => {
  const { server } = setup(false);
  retitleSermon('Sermon part 3');
  const sent = () => (server.saveField as jest.Mock).mock.calls.map(([request]) => request.value);
  await waitFor(() => expect(sent()).toEqual(['Sermon part 3']));

  await press('Undo');
  await waitFor(() => expect(sent()).toEqual(['Sermon part 3', 'Sermon']));
  expect(row('Sermon')).toBeInTheDocument();
  expect(flow()).not.toHaveTextContent('Sermon part 3');

  await press('Redo');
  await waitFor(() => expect(sent()).toEqual(['Sermon part 3', 'Sermon', 'Sermon part 3']));
});

it('takes a field edit back and puts it back on the device while offline, sending nothing', async () => {
  const { server, store } = setup(true);
  retitleSermon('Sermon part 3');
  const drafted = async () => (await store.loadDraft(MARA, 2291))?.fields.map((field) => field.value) ?? [];
  await waitFor(async () => expect(await drafted()).toEqual(['Sermon part 3']));

  await press('Undo');
  await waitFor(() => expect(flow()).not.toHaveTextContent('Sermon part 3'));
  await waitFor(async () => expect(await drafted()).not.toContain('Sermon part 3'));

  await press('Redo');
  await waitFor(async () => expect(await drafted()).toEqual(['Sermon part 3']));
  expect(row('Sermon part 3')).toBeInTheDocument();
  expect(server.saveField).not.toHaveBeenCalled();
});
