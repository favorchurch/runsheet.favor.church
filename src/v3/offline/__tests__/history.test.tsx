/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { barButton, menu, menuDelete, titles } from '@/v3/workspace/__fixtures__/sharedHistory';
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
  const host = (shown: typeof plan, away: boolean) => (
    <OfflineWorkspace plan={shown} title="Sunday Service" sub="Sun 13 Dec · Manila" identity={MARA} server={server} store={store} debounceMs={5} offline={away} />
  );
  const view = render(host(plan, offline));
  /** The connection changes, with the plan as last loaded. */
  const connect = (online: boolean, activities = plan.activities) => view.rerender(host({ ...plan, activities }, !online));
  return { server, store, plan, connect };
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
    fireEvent.click(barButton(name));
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

it('takes a move back and puts it back on the device while offline, sending nothing', async () => {
  const { server, store } = setup(true);
  const move = jest.spyOn(server.actions, 'moveActivity');
  const before = titles();
  menu('MC2', 'Move up');
  await waitFor(() => expect(titles()).not.toEqual(before));
  const after = titles();
  const moves = async () => (await store.loadDraft(MARA, 2291))?.moves.map((made) => made.direction) ?? [];
  await waitFor(async () => expect(await moves()).toEqual(['up']));

  await press('Undo');
  await waitFor(() => expect(titles()).toEqual(before));
  await waitFor(async () => expect(await moves()).not.toEqual(['up']));
  expect(barButton('Redo')).toBeEnabled();

  await press('Redo');
  await waitFor(() => expect(titles()).toEqual(after));
  expect(move).not.toHaveBeenCalled();
});

type Activities = ReturnType<typeof fixturePlan>['activities'];
/** The plan as reloaded once an activity was made: a copy of the last one, under the id the save answered. */
const withNew = (activities: Activities): Activities => [
  ...activities,
  // Its own objects, as a reload gives: the device copy drops one it has already seen.
  { ...(JSON.parse(JSON.stringify(activities[activities.length - 1])) as Activities[number]), id: 1000, title: 'New activity', titleText: 'New activity' },
];

it.each([
  ['an added activity', () => fireEvent.click(screen.getByRole('button', { name: 'Add activity' })), withNew, 'Could not take out "New activity". Deleting activities needs a connection.'],
  ['a duplicate', () => menu('MC2', 'Duplicate'), withNew, 'Could not take out "New activity". Deleting activities needs a connection.'],
  [
    'a delete',
    () => menuDelete('MC2'),
    (activities: Activities) => activities.filter((a) => a.titleText !== 'MC2'),
    'Could not bring back "MC2". Undo needs a connection.',
  ],
] as const)('keeps the step of %s while offline, says why, and takes it back once connected', async (_name, change, reloaded, message) => {
  const { server, plan, connect } = setup(false);
  const spies = (['deleteActivity', 'restoreActivity'] as const).map((name) => jest.spyOn(server.actions, name));
  const before = titles();
  change();
  await waitFor(() => expect(titles()).not.toEqual(before));
  const after = reloaded(plan.activities);
  const calls = () => spies.map((spy) => spy.mock.calls.length);
  const made = calls();

  connect(false, after);
  const offline = titles();
  await press('Undo');
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(titles()).toEqual(offline);
  expect(barButton('Undo')).toBeEnabled();
  expect(barButton('Redo')).toBeDisabled();
  expect(calls()).toEqual(made);

  connect(true, after);
  await press('Undo');
  await waitFor(() => expect(barButton('Redo')).toBeEnabled());
  expect(calls()).not.toEqual(made);
});
