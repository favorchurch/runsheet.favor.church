/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { draftSend } from '@/v3/bulk/__fixtures__/harness';
import { openDraftDevice } from '@/v3/draft/device/store';
import { barButton, field, flow, menu, menuDelete, openEditor, press, row, saveEditor, titles } from '@/v3/workspace/__fixtures__/sharedHistory';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createFakeIndexedDb } from '../__fixtures__/fakeIndexedDb';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

/*
 * Issue 307: the Timeline's Undo and Redo under the offline-capable host the service route renders. A step is made
 * at Save (runsheet 542) and writes at once, so offline it waits.
 */

// A loaded runner can take past the 1 s default for debounced saves to settle.
configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));

async function setup(offline: boolean) {
  const plan = fixturePlan({ canEdit: true });
  const server: OfflineServer = {
    saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: HISTORY })),
    actions: { ...fixtureActions(plan), refresh: jest.fn() },
    applyBatch: jest.fn(async () => ({ success: true, results: [] })),
    loadPlan: jest.fn(async () => plan),
  };
  const store = new OfflineStore(createMemoryArea());
  const device = await openDraftDevice(createFakeIndexedDb());
  const send = draftSend();
  const read = jest.spyOn(device, 'load');
  const draft = { identity: MARA, device, send };
  const host = (shown: typeof plan, away: boolean) => (
    <OfflineWorkspace plan={shown} title="Sunday Service" sub="Sun 13 Dec · Manila" identity={MARA} server={server} store={store} draft={draft} debounceMs={5} offline={away} />
  );
  const view = render(host(plan, offline));
  // What is done before the kept draft has been read is dropped, and a loaded machine reads it late.
  await waitFor(() => expect(read).toHaveBeenCalled());
  await act(async () => void (await read.mock.results[0].value));
  await tick();
  /** The connection changes, with the plan as last loaded. */
  const connect = (online: boolean, activities = plan.activities) => view.rerender(host({ ...plan, activities }, !online));
  const sent = () => (server.saveField as jest.Mock).mock.calls.map(([request]) => request.value);
  return { server, device, send, plan, connect, sent };
}

/** Retitles the Sermon in the editor, without pressing Save. */
function typeSermon(title: string) {
  openEditor('Sermon');
  fireEvent.change(field('Title'), { target: { value: title } });
}

beforeEach(() => {
  window.localStorage.clear();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

it('takes a saved field edit back and puts it back through the live save', async () => {
  const w = await setup(false);
  typeSermon('Sermon part 3');
  expect(w.send).not.toHaveBeenCalled();
  await saveEditor();
  expect(w.send).toHaveBeenCalledTimes(1);
  expect(w.sent()).toEqual([]);

  await press('Undo');
  await waitFor(() => expect(w.sent()).toEqual(['Sermon']));
  expect(row('Sermon')).toBeInTheDocument();
  expect(flow()).not.toHaveTextContent('Sermon part 3');

  await press('Redo');
  await waitFor(() => expect(w.sent()).toEqual(['Sermon', 'Sermon part 3']));
});

it('holds Undo off while offline after a Save, sending nothing, and takes the edit back once connected', async () => {
  const w = await setup(false);
  typeSermon('Sermon part 3');
  await saveEditor();

  w.connect(false);
  await tick();
  expect(barButton('Undo')).toBeDisabled();
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
  await tick();
  expect(w.sent()).toEqual([]);
  expect(row('Sermon part 3')).toBeInTheDocument();

  w.connect(true);
  await tick();
  await press('Undo');
  await waitFor(() => expect(w.sent()).toEqual(['Sermon']));
});

it('keeps a move made offline in the draft, takes it back with Cancel and brings it back with Undo, sending nothing', async () => {
  const w = await setup(true);
  const move = jest.spyOn(w.server.actions, 'moveActivity');
  const before = titles();
  menu('MC2', 'Move up');
  await waitFor(() => expect(titles()).not.toEqual(before));
  const after = titles();
  const placed = async () => (await w.device.load(MARA, 2291))?.draft.edits.placed.map((place) => place.id) ?? [];
  await waitFor(async () => expect(await placed()).toEqual([ACT.mc2]));

  fireEvent.click(within(document.querySelector<HTMLElement>('.v3-wsbar')!).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(titles()).toEqual(before));
  await waitFor(async () => expect(await placed()).toEqual([]));

  fireEvent.click(document.querySelector<HTMLElement>('.v3-dt-undo')!);
  await waitFor(() => expect(titles()).toEqual(after));
  await waitFor(async () => expect(await placed()).toEqual([ACT.mc2]));
  expect(move).not.toHaveBeenCalled();
  expect(w.send).not.toHaveBeenCalled();
});

type Activities = ReturnType<typeof fixturePlan>['activities'];
/** The plan as reloaded once an activity was made: a copy of the last one, under the id the Save answered. */
const withNew = (activities: Activities): Activities => [
  ...activities,
  // Its own objects, as a reload gives: the device copy drops one it has already seen.
  { ...(JSON.parse(JSON.stringify(activities[activities.length - 1])) as Activities[number]), id: 500, title: 'New activity', titleText: 'New activity' },
];

it.each([
  [
    'an added activity',
    async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
      await saveEditor();
    },
    withNew,
  ],
  [
    'a duplicate',
    async () => {
      menu('MC2', 'Duplicate');
      await saveEditor();
    },
    withNew,
  ],
  ['a delete', async () => menuDelete('MC2'), (activities: Activities) => activities.filter((a) => a.titleText !== 'MC2')],
] as const)('holds the step of %s while offline and takes it back once connected', async (_name, change, reloaded) => {
  const w = await setup(false);
  const spies = (['deleteActivity', 'restoreActivity'] as const).map((name) => jest.spyOn(w.server.actions, name));
  const before = titles();
  await change();
  await waitFor(() => expect(titles()).not.toEqual(before));
  await waitFor(() => expect(barButton('Undo')).toBeEnabled());
  const after = reloaded(w.plan.activities);
  const calls = () => spies.map((spy) => spy.mock.calls.length);
  const made = calls();

  w.connect(false, after);
  await tick();
  const offline = titles();
  expect(barButton('Undo')).toBeDisabled();
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
  await tick();
  expect(titles()).toEqual(offline);
  expect(barButton('Redo')).toBeDisabled();
  expect(calls()).toEqual(made);

  w.connect(true, after);
  await tick();
  await press('Undo');
  await waitFor(() => expect(barButton('Redo')).toBeEnabled());
  expect(calls()).not.toEqual(made);
});
