/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { openDraftDevice, type DraftDevice } from '@/v3/draft/device/store';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import type { MenuItem } from '@/v3/ui';
import { bar, editor, field, openEditorOn, press, rowMenu, stored, titles, type } from '@/v3/workspace/__fixtures__/cardsDraft';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createFakeIndexedDb } from '../__fixtures__/fakeIndexedDb';
import { createDraft } from '../draft';
import { OfflineWorkspace, offlineMenuItems, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea, toCachedServicePlan } from '../store';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
type Send = jest.Mock<Promise<SaveDraftResult>, [SaveDraftInput]>;
type Stored = Extract<SaveDraftResult, { items: unknown }>;
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
beforeEach(() => {
  window.localStorage.clear();
  // The workspace keeps its view in the address: a test that opened the Table must not leave the next one there.
  window.history.replaceState(null, '', '/');
});

function server(plan: ServicePlan) {
  return {
    saveField: jest.fn(async (r: FieldSaveRequest) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: HISTORY })),
    actions: { ...fixtureActions(plan), refresh: jest.fn() },
    applyBatch: jest.fn(async () => ({ success: true, results: [] })),
    loadPlan: jest.fn(async () => plan),
  } satisfies OfflineServer;
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const rowButton = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M \\d+ min ${title}`) });
const saveButton = () => within(editor()!).getByRole('button', { name: 'Save' });
const closed = () => waitFor(() => expect(editor()).toBeNull());
const foundDialog = () => screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' });

/** What the draft on this device holds. */
const kept = async (device: DraftDevice) => (await device.load(MARA, 2291))?.draft.edits;
const keptCells = async (device: DraftDevice) => Object.values((await kept(device))?.cells ?? {});

async function setup({
  offline,
  store = new OfflineStore(createMemoryArea()),
  plan = fixturePlan({ canEdit: true }),
  device: given,
}: {
  offline: boolean;
  store?: OfflineStore;
  plan?: ServicePlan;
  device?: DraftDevice;
}) {
  const device = given ?? (await openDraftDevice(createFakeIndexedDb()));
  const srv = server(plan);
  const send: Send = jest.fn(async (input: SaveDraftInput) => stored(input));
  const props = {
    plan,
    title: 'Sunday Service',
    time: '9:00 AM',
    sub: 'Sun 13 Dec · Manila',
    identity: MARA,
    server: srv,
    store,
    draft: { identity: MARA, device, send },
    debounceMs: 5,
  };
  const view = render(<OfflineWorkspace {...props} offline={offline} />);
  await tick();
  const show = (away: boolean, next: ServicePlan = plan) => view.rerender(<OfflineWorkspace {...props} plan={next} offline={away} />);
  /** Nothing has been written to Rock by any way but the draft's own Save. */
  const nothingElseSent = () => {
    expect(srv.saveField).not.toHaveBeenCalled();
    expect(srv.applyBatch).not.toHaveBeenCalled();
  };
  return { store, device, server: srv, send, view, plan, nothingElseSent, goOnline: (next?: ServicePlan) => show(false, next), goOffline: () => show(true) };
}

/** The plan as a later read returns it, with the Sermon retitled by someone else. */
function retitled(plan: ServicePlan, title: string): ServicePlan {
  return {
    ...plan,
    loadedAt: new Date(Date.parse(plan.loadedAt) + 60_000).toISOString(),
    activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, title, titleText: title, fields: { ...a.fields, ACTIVITYTITLE: title } } : a)),
  };
}

/** A Save that stores all but the named field. */
const without = (name: string) => async (input: SaveDraftInput): Promise<SaveDraftResult> => {
  const all = stored(input) as Stored;
  return { ...all, status: 'partial', items: all.items.map((item) => (item.target.kind === 'field' && item.target.field === name ? { ...item, state: 'not-stored' as const } : item)) };
};

/** A device whose first read waits for `release`. */
function slowRead(device: DraftDevice) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const load = device.load.bind(device);
  device.load = async (...args) => {
    await gate;
    return load(...args);
  };
  return { load, release: () => act(async () => release()) };
}

describe('offline where the device does not hold the draft (runsheet 542)', () => {
  it('asks in the editor head to keep the page open, and says kept again once a write works', async () => {
    const factory = createFakeIndexedDb();
    const w = await setup({ offline: true, device: await openDraftDevice(factory) });
    factory.failWrites = true;
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    await tick();
    expect(within(editor()!).getByText('Offline. Keep this page open.')).toBeInTheDocument();
    expect(within(editor()!).queryByText('Offline. Kept on this device.')).toBeNull();

    factory.failWrites = false;
    type('Title', 'Sermon part 4');
    await waitFor(() => expect(within(editor()!).getByText('Offline. Kept on this device.')).toBeInTheDocument());
    expect(w.send).not.toHaveBeenCalled();
    w.nothingElseSent();
  });
});

describe('offline editing', () => {
  it('keeps edits on this device, says so, and offers them after a reload', async () => {
    const w = await setup({ offline: true });
    expect(screen.queryByText(/Offline\. Showing what was last confirmed/)).toBeNull();
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    expect(within(editor()!).getByText('Changed')).toBeInTheDocument();
    await waitFor(() => expect(within(editor()!).getByText('Offline. Kept on this device.')).toBeInTheDocument());
    expect(saveButton()).toBeDisabled();
    await waitFor(async () =>
      expect(await keptCells(w.device)).toEqual([expect.objectContaining({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', base: 'Sermon', value: 'Sermon part 3' })]),
    );

    // A reload offline offers the change kept on the device.
    w.view.unmount();
    await setup({ offline: true, device: w.device, store: w.store });
    const dialog = await foundDialog();
    expect(dialog).toHaveTextContent('1 change to Sermon');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(field('Title')).toHaveValue('Sermon part 3'));
  });

  it('changes the order offline and keeps the move on the device, with Save off', async () => {
    const w = await setup({ offline: true });
    rowMenu('Runsheet Huddle', 'Move down');
    await waitFor(() => expect(titles().slice(0, 2)).toEqual(['All-In Huddle', 'Runsheet Huddle']));
    await waitFor(async () => expect((await kept(w.device))?.placed).toEqual([expect.objectContaining({ id: 1 })]));
    expect(rowButton('Runsheet Huddle')).toHaveTextContent('8:15 AM');
    expect(within(bar()).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(w.send).not.toHaveBeenCalled();
    w.nothingElseSent();
  });

  it('adds into the draft offline, and says deleting needs a connection', async () => {
    const w = await setup({ offline: true });
    const add = jest.spyOn(w.server.actions, 'addActivity');
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(rowButton('MC1').closest('li')!).getByRole('button', { name: 'Add below' }));
    expect(within(editor()!).getByRole('heading', { name: 'New activity' })).toBeInTheDocument();
    expect(add).not.toHaveBeenCalled();
    press('Cancel');
    await closed();

    rowMenu('MC1', 'Delete');
    fireEvent.click(screen.getByRole('button', { name: 'Delete activity' }));
    expect(await screen.findByText('Could not delete "MC1". Deleting activities needs a connection.')).toBeInTheDocument();
    expect(w.send).not.toHaveBeenCalled();
  });

  it('disables export, history and service delete offline, saying why', () => {
    const items: MenuItem[] = [
      { id: 'share', label: 'Share', onSelect: jest.fn() },
      { id: 'pdf', label: 'Export PDF', onSelect: jest.fn() },
      { id: 'history', label: 'Version history', onSelect: jest.fn() },
      { id: 'delete-service', label: 'Delete runsheet', onSelect: jest.fn() },
    ];
    const marked = offlineMenuItems(items, true)!;
    expect(marked.map((i) => Boolean(i.disabled))).toEqual([false, true, true, true]);
    expect(marked[1].onSelect).toBeUndefined();
    render(<>{marked[1].label}</>);
    expect(screen.getByText(/Needs a connection/)).toBeInTheDocument();
    expect(offlineMenuItems(items, false)).toBe(items);
  });
});

describe('reconnect', () => {
  it('sends nothing when the connection returns, and Save sends the change once with the value it was made against', async () => {
    const w = await setup({ offline: true });
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    w.goOnline();
    await tick();
    expect(w.send).not.toHaveBeenCalled();
    w.nothingElseSent();

    press('Save');
    await closed();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.send.mock.calls[0][0].fields).toEqual([expect.objectContaining({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue: 'Sermon', value: 'Sermon part 3' })]);
    await waitFor(async () => expect(await w.device.load(MARA, 2291)).toBeNull());
    expect(w.server.actions.refresh).toHaveBeenCalled();
    w.nothingElseSent();
  });

  it('asks about a field someone else saved while you were away, and sends nothing until a pick', async () => {
    const w = await setup({ offline: true });
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    w.goOnline(retitled(w.plan, 'Message'));
    await tick();
    const note = within(editor()!).getByRole('alert');
    expect(note).toHaveTextContent('saved Title while you were editing. Yours is not saved.');
    expect(note).toHaveTextContent('Theirs: Message');

    press('Save');
    expect(within(editor()!).getByRole('button', { name: 'Keep mine' })).toHaveFocus();
    expect(w.send).not.toHaveBeenCalled();
    press('Keep mine');
    expect(w.send).not.toHaveBeenCalled();
    press('Save');
    await closed();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.send.mock.calls[0][0].fields).toEqual([expect.objectContaining({ baseValue: 'Message', value: 'Sermon part 3' })]);
    w.nothingElseSent();
  });

  it('after a Save, makes the next offline change against what was saved', async () => {
    const w = await setup({ offline: false });
    openEditorOn('Sermon');
    type('Title', 'Sermon live');
    press('Save');
    await closed();
    w.goOffline();
    openEditorOn('Sermon live');
    type('Title', 'Sermon live 2');
    await waitFor(async () => expect(await keptCells(w.device)).toEqual([expect.objectContaining({ base: 'Sermon live', value: 'Sermon live 2' })]));
    expect(w.send).toHaveBeenCalledTimes(1);
  });

  it('offers an older offline change that waited for a decision, keeps it across a reload, and never writes over theirs by itself', async () => {
    const plan = fixturePlan({ canEdit: true });
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    await store.saveDraft({
      ...createDraft(MARA, plan.channelId, toCachedServicePlan(plan)),
      status: 'review',
      review: {
        synced: 0,
        others: 1,
        othersBy: ['Paolo Reyes'],
        cards: [{ id: 'f-1', kind: 'field', itemId: ACT.sermon, title: 'Sermon', field: 'ACTIVITYTITLE', fieldLabel: 'Title', mine: 'Sermon part 3', theirs: 'Message' }],
        decisions: {},
        applied: [],
      },
    });
    const w = await setup({ offline: false, store, plan });
    const dialog = await foundDialog();
    expect(dialog).toHaveTextContent('1 change to this runsheet');
    await waitFor(async () => expect(await store.loadDraft(MARA, 2291)).toBeNull());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.getAllByText(/1 to review/).length).toBeGreaterThan(0));
    expect(w.send).not.toHaveBeenCalled();
    w.nothingElseSent();

    w.view.unmount();
    const again = await setup({ offline: false, device: w.device, store, plan });
    expect(await foundDialog()).toHaveTextContent('1 change to this runsheet');
    expect(again.send).not.toHaveBeenCalled();
    again.nothingElseSent();
  });

  it('keeps everything when a Save gets no answer, and Try again sends it', async () => {
    const w = await setup({ offline: false });
    w.send.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    press('Save');
    await waitFor(() => expect(within(editor()!).getByRole('alert')).toHaveTextContent('No answer, so it may have been saved. Press Try again to check.'));
    expect(field('Title')).toHaveValue('Sermon part 3');
    expect(await keptCells(w.device)).toEqual([expect.objectContaining({ value: 'Sermon part 3' })]);
    press('Try again');
    await closed();
    expect(w.send).toHaveBeenCalledTimes(2);
    await waitFor(async () => expect(await w.device.load(MARA, 2291)).toBeNull());
  });

  it('sends only what a Save did not store on Try again', async () => {
    const w = await setup({ offline: false });
    w.send.mockImplementationOnce(without('ACTIVITYTITLE'));
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    type('Duration', '50');
    press('Save');
    await waitFor(() => expect(within(editor()!).getByRole('alert')).toHaveTextContent('Title is not saved. The duration is saved.'));
    press('Try again');
    await closed();
    expect(w.send.mock.calls[1][0].fields).toEqual([expect.objectContaining({ field: 'ACTIVITYTITLE', value: 'Sermon part 3' })]);
  });

  it('marks on the device what a Save sends, so a page closed before the answer knows it may have arrived', async () => {
    const w = await setup({ offline: false });
    w.send.mockImplementationOnce(() => new Promise<SaveDraftResult>(() => undefined));
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    press('Save');
    await waitFor(async () => expect(await keptCells(w.device)).toEqual([expect.objectContaining({ value: 'Sermon part 3', sent: 'Sermon part 3' })]));
    expect(w.send).toHaveBeenCalledTimes(1);
  });

  it('holds the editor, Cancel and Discard while a Save is on its way, so nothing typed is lost', async () => {
    const w = await setup({ offline: false });
    let answer!: () => void;
    w.send.mockImplementationOnce((input) => new Promise<SaveDraftResult>((resolve) => (answer = () => resolve(stored(input)))));
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    press('Save');
    await waitFor(() => expect(w.send).toHaveBeenCalledTimes(1));
    expect(editor()!.querySelector('.v3-ed-b')).toHaveAttribute('inert');
    expect(within(editor()!).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    press('Close editor');
    expect(within(screen.getByRole('dialog', { name: 'Save changes to Sermon?' })).getByRole('button', { name: 'Discard' })).toBeDisabled();
    await act(async () => answer());
    await waitFor(async () => expect(await w.device.load(MARA, 2291)).toBeNull());
    expect(w.send).toHaveBeenCalledTimes(1);
  });

  it('sends nothing while one field is invalid, and everything once it is fixed', async () => {
    const w = await setup({ offline: false });
    openEditorOn('Sermon');
    type('Title', '');
    type('Duration', '50');
    press('Save');
    expect(field('Title')).toHaveFocus();
    await tick();
    expect(w.send).not.toHaveBeenCalled();
    type('Title', 'Sermon, part 2');
    press('Save');
    await closed();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.send.mock.calls[0][0].fields.map((f) => [f.field, f.baseValue, f.value]).sort()).toEqual([
      ['ACTIVITYTITLE', 'Sermon', 'Sermon, part 2'],
      ['DURATION', '45', '50'],
    ]);
  });

  /** A draft left on the device by an earlier visit: MC2 retitled. */
  async function leftBehind() {
    const w = await setup({ offline: true });
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    await waitFor(async () => expect(await keptCells(w.device)).toHaveLength(1));
    w.view.unmount();
    return w;
  }

  it('takes no typing until the device copy has been read', async () => {
    const before = await leftBehind();
    const slow = slowRead(before.device);
    await setup({ offline: true, device: before.device });
    openEditorOn('Sermon');
    expect(editor()!.querySelector('.v3-ed-b')).toHaveAttribute('inert');
    type('Title', 'Sermon part 3');
    await tick();
    expect(Object.values((await slow.load(MARA, 2291))!.draft.edits.cells).map((c) => c.value)).toEqual(['MC2 and offering']);
    await slow.release();
    expect(await foundDialog()).toHaveTextContent('1 change to MC2');
  });

  it('takes no move until the device copy has been read, and then offers the copy whole', async () => {
    const before = await leftBehind();
    const slow = slowRead(before.device);
    await setup({ offline: true, device: before.device });
    rowMenu('Runsheet Huddle', 'Move down');
    await tick();
    expect((await slow.load(MARA, 2291))!.draft.edits.placed).toEqual([]);
    await slow.release();
    expect(await foundDialog()).toHaveTextContent('1 change to MC2');
    expect((await slow.load(MARA, 2291))!.draft.edits.placed).toEqual([]);
  });

  it('keeps the device copy when something typed before it was read is taken back', async () => {
    const before = await leftBehind();
    const slow = slowRead(before.device);
    await setup({ offline: true, device: before.device });
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    type('Title', 'Sermon');
    await slow.release();
    await tick();
    expect(Object.values((await slow.load(MARA, 2291))!.draft.edits.cells).map((c) => c.value)).toEqual(['MC2 and offering']);
  });

  it('discards only after the person says so', async () => {
    const w = await setup({ offline: true });
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    await waitFor(async () => expect(await keptCells(w.device)).toHaveLength(1));
    press('Close editor');
    const question = () => screen.getByRole('dialog', { name: 'Save changes to Sermon?' });
    fireEvent.click(within(question()).getByRole('button', { name: 'Keep editing' }));
    expect(await keptCells(w.device)).toHaveLength(1);
    press('Close editor');
    fireEvent.click(within(question()).getByRole('button', { name: 'Discard' }));
    await waitFor(async () => expect(await w.device.load(MARA, 2291)).toBeNull());
    w.goOnline();
    await tick();
    expect(w.send).not.toHaveBeenCalled();
    w.nothingElseSent();
  });

  it('keeps a draft discarded after a failed Save, and sends it no more', async () => {
    const w = await setup({ offline: false });
    w.send.mockResolvedValue({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    press('Save');
    await waitFor(() => expect(within(editor()!).getByRole('alert')).toBeInTheDocument());
    press('Cancel');
    await closed();
    await waitFor(async () => expect(await w.device.load(MARA, 2291)).toBeNull());
    await tick();
    expect(w.send).toHaveBeenCalledTimes(1);
  });

  it('when edit access changed while offline, keeps the draft and sends nothing by another way', async () => {
    const w = await setup({ offline: true });
    w.send.mockResolvedValue({ status: 'failed', reason: 'unauthorized', error: 'No edit access.' });
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    w.goOnline();
    await tick();
    press('Save');
    await waitFor(() => expect(within(editor()!).getByRole('alert')).toHaveTextContent('Could not save. Your changes are still here.'));
    expect(await keptCells(w.device)).toHaveLength(1);

    // The next read says they may only look: no editor, and nothing more goes.
    w.goOnline({ ...w.plan, canEdit: false, loadedAt: new Date(Date.parse(w.plan.loadedAt) + 60_000).toISOString() });
    await tick();
    expect(editor()).toBeNull();
    expect(w.send).toHaveBeenCalledTimes(1);
    w.nothingElseSent();
  });
});

describe('offline reading copy', () => {
  it('keeps the last confirmed plan for this person and campus, never the preacher notes', async () => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    const plan = fixturePlan({ canEdit: true, entitled: true });
    await setup({ offline: false, store, plan });
    await waitFor(async () => expect(await store.loadPlan(MARA, plan.channelId)).not.toBeNull());
    const cached = await store.loadPlan(MARA, plan.channelId);
    expect(cached).toMatchObject({ title: 'Sunday Service', confirmedAt: plan.loadedAt });
    expect(JSON.stringify(cached)).not.toContain('rooted-3.pdf');
    expect(await store.loadPlan({ ...MARA, campus: 'BNE' }, plan.channelId)).toBeNull();
  });

  // Claiming the device is OfflineSupport's: a workspace in a tab left open must not take it from the next person.
  it("leaves another person's device alone", async () => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(777);
    await store.savePlan(
      { personId: 777, campus: 'MNL' },
      { channelId: 1, plan: fixturePlan({ canEdit: false, channelId: 1 }), title: 'X', sub: '', songs: {}, confirmedAt: '' },
    );
    await setup({ offline: false, store });
    await tick();
    expect(await store.currentPersonId()).toBe(777);
    expect(await store.listPlans(777)).toHaveLength(1);
  });

  it('shows viewers the offline strip with team views still working', async () => {
    const plan = fixturePlan({ canEdit: false });
    await setup({ offline: true, plan });
    expect(await screen.findByText(/Team views still work\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /More actions for/ })).not.toBeInTheDocument();
  });
});

afterEach(async () => {
  await act(async () => undefined);
});
