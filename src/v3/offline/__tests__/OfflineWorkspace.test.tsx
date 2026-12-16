/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ApplyOfflineBatchResult, OfflineOp, OfflineOpResult, ServicePlan } from '@/lib/v3/plan/types';
import type { MenuItem } from '@/v3/ui';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflineWorkspace, offlineMenuItems, type OfflineServer } from '../OfflineWorkspace';
import { createDraft, recordField } from '../draft';
import { OfflineStore, createMemoryArea, toCachedServicePlan } from '../store';
import type { OfflineDraft } from '../types';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const PAOLO = { personId: 2, displayName: 'Paolo Reyes', changedAt: '' };
type Reply = (op: OfflineOp) => OfflineOpResult['result'];
const saved: Reply = (op) =>
  op.kind === 'saveField'
    ? { status: 'saved', itemId: 1, field: op.field, value: op.value, history: HISTORY }
    : { status: 'saved', itemId: 1, history: HISTORY };

function server(plan: ServicePlan, reply: Reply = saved): OfflineServer & { applyBatch: jest.Mock; refresh: jest.Mock } {
  const refresh = jest.fn();
  return {
    saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: HISTORY })),
    actions: { ...fixtureActions(plan), refresh },
    refresh,
    applyBatch: jest.fn(async (ops: OfflineOp[]): Promise<ApplyOfflineBatchResult> => {
      const results = ops.map((op) => ({ opId: op.opId, result: reply(op) }));
      return { success: results.every((r) => r.result.status === 'saved'), results };
    }),
    loadPlan: jest.fn(async () => plan),
  };
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const rowButton = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M \\d+ min ${title}`) });
const titles = () => Array.from(flow().querySelectorAll(':scope > li .v3-act-title')).map((el) => el.textContent);
const editor = () => screen.getByRole('region', { name: 'Edit activity' });

function setup({
  offline,
  reply,
  store = new OfflineStore(createMemoryArea()),
  plan = fixturePlan({ canEdit: true }),
  editingId,
  moreItems,
}: {
  offline: boolean;
  reply?: Reply;
  store?: OfflineStore;
  plan?: ServicePlan;
  editingId?: number;
  moreItems?: MenuItem[];
}) {
  const srv = server(plan, reply);
  const props = {
    plan,
    title: 'Sunday Service',
    time: '9:00 AM',
    sub: 'Sun 13 Dec · Manila',
    identity: MARA,
    server: srv,
    store,
    debounceMs: 5,
    initialEditingId: editingId,
    moreItems,
  };
  const view = render(<OfflineWorkspace {...props} offline={offline} />);
  const goOnline = () => view.rerender(<OfflineWorkspace {...props} offline={false} />);
  const goOffline = () => view.rerender(<OfflineWorkspace {...props} offline={true} />);
  return { store, server: srv, view, goOnline, goOffline, plan };
}

async function typeTitleOffline(store: OfflineStore, value = 'Sermon part 3') {
  fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value } });
  await waitFor(async () => expect((await store.loadDraft(MARA, 2291))?.fields).toHaveLength(1));
}

describe('offline editing', () => {
  it('keeps edits on this device, says so, and persists them for a reload', async () => {
    const { store, view } = setup({ offline: true, editingId: ACT.sermon });
    await screen.findByText(/Offline\. Showing what was last confirmed at/);
    expect(screen.getByText(/Edits stay on this device until you reconnect\./)).toBeInTheDocument();

    await typeTitleOffline(store);
    expect(within(editor()).getByText('On this device only')).toBeInTheDocument();
    expect(within(editor()).getByText('Offline. Saved on this device.')).toBeInTheDocument();
    expect(screen.getByText(/Offline · 1 waiting/)).toBeInTheDocument();
    expect(within(rowButton('Sermon part 3')).getByText('Saved on this device, not synced')).toBeInTheDocument();
    const draft = await store.loadDraft(MARA, 2291);
    expect(draft?.fields[0]).toMatchObject({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', base: 'Sermon', value: 'Sermon part 3' });

    // A reload offline brings the change back from the device.
    view.unmount();
    setup({ offline: true, store });
    expect(await screen.findByText('Sermon part 3')).toBeInTheDocument();
    expect(within(rowButton('Sermon part 3')).getByText('Saved on this device, not synced')).toBeInTheDocument();
  });

  it('changes the order offline and keeps the move on the device', async () => {
    const { store } = setup({ offline: true });
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Runsheet Huddle' }));
    fireEvent.click(
      within(screen.getByRole('menu', { name: 'More actions for Runsheet Huddle' })).getByRole('menuitem', { name: 'Move down' }),
    );
    await waitFor(() => expect(titles().slice(0, 2)).toEqual(['All-In Huddle', 'Runsheet Huddle']));
    await waitFor(async () =>
      expect((await store.loadDraft(MARA, 2291))?.moves).toEqual([
        expect.objectContaining({ itemId: 1, direction: 'down', baseAfterItemId: null }),
      ]),
    );
    expect(rowButton('Runsheet Huddle')).toHaveTextContent('8:15 AM');
  });

  it('says adding, duplicating and deleting activities need a connection', async () => {
    setup({ offline: true });
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(rowButton('MC1').closest('li')!).getByRole('button', { name: 'Add below' }));
    expect(await screen.findByText('Could not add an activity. Adding activities needs a connection.')).toBeInTheDocument();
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
  it('syncs clean changes at once with the value they were made against, and clears the device copy', async () => {
    const { store, server: srv, goOnline } = setup({ offline: true, editingId: ACT.sermon });
    await typeTitleOffline(store);
    goOnline();
    expect(await screen.findByText('Back online. 1 change synced.')).toBeInTheDocument();
    expect(srv.applyBatch).toHaveBeenCalledTimes(1);
    expect(srv.applyBatch.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        kind: 'saveField',
        itemId: ACT.sermon,
        field: 'ACTIVITYTITLE',
        baseValue: 'Sermon',
        value: 'Sermon part 3',
      }),
    ]);
    await waitFor(async () => expect(await store.loadDraft(MARA, 2291)).toBeNull());
    expect(srv.refresh).toHaveBeenCalled();
  });

  const conflict: Reply = (op) =>
    op.kind === 'saveField' && op.baseValue === 'Sermon'
      ? { status: 'conflict', itemId: ACT.sermon, field: 'ACTIVITYTITLE', theirs: 'Message', by: PAOLO }
      : saved(op);

  it('opens Review offline changes for a conflict; Apply and sync unlocks only once decided', async () => {
    const { store, server: srv, goOnline } = setup({ offline: true, editingId: ACT.sermon, reply: conflict });
    await typeTitleOffline(store);
    goOnline();

    const strip = await screen.findByText(/1 needs your decision and is saved on this device only\./);
    expect(screen.getByRole('button', { name: /1 to review/ })).toBeInTheDocument();
    fireEvent.click(within(strip.closest('.v3-off-strip')! as HTMLElement).getByRole('button', { name: 'Review' }));

    const sheet = screen.getByRole('dialog', { name: 'Review offline changes' });
    expect(within(sheet).getByText('1 of 1 · Same field edited')).toBeInTheDocument();
    expect(within(sheet).getByText('Sermon · Title')).toBeInTheDocument();
    expect(within(sheet).getByRole('radio', { name: /Your offline edit Sermon part 3/ })).toHaveAttribute('aria-checked', 'false');
    expect(within(sheet).getByRole('radio', { name: /Paolo Reyes Message/ })).toBeInTheDocument();
    const apply = within(sheet).getByRole('button', { name: 'Apply and sync' });
    expect(apply).toBeDisabled();
    expect(within(sheet).getByText('0 of 1 decided')).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('radio', { name: /Your offline edit/ }));
    expect(within(sheet).getByText('1 of 1 decided')).toBeInTheDocument();
    expect(apply).toBeEnabled();
    srv.applyBatch.mockImplementation(async (ops: OfflineOp[]) => ({
      success: true,
      results: ops.map((op) => ({ opId: op.opId, result: saved(op) })),
    }));
    fireEvent.click(apply);

    expect(await screen.findByText('Offline changes synced.')).toBeInTheDocument();
    expect(srv.applyBatch.mock.calls[1][0]).toEqual([
      expect.objectContaining({ kind: 'saveField', baseValue: 'Message', value: 'Sermon part 3' }),
    ]);
    await waitFor(async () => expect(await store.loadDraft(MARA, 2291)).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Review offline changes' })).not.toBeInTheDocument();
  });

  it('while decisions wait, a change saved live is what the next offline change is made against', async () => {
    const { store, server: srv, goOnline, goOffline } = setup({ offline: true, editingId: ACT.sermon, reply: conflict });
    await typeTitleOffline(store);
    goOnline();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decide later' }));

    // Online with the review waiting: the title is edited live and Rock confirms it.
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon live' } });
    await waitFor(() => expect(srv.saveField).toHaveBeenCalledWith(expect.objectContaining({ value: 'Sermon live' })));

    // The connection drops: the confirmed title stays on screen and on the device, not the older one.
    await waitFor(async () =>
      expect((await store.loadDraft(MARA, 2291))?.base.activities.find((a) => a.id === ACT.sermon)?.fields.ACTIVITYTITLE).toBe(
        'Sermon live',
      ),
    );
    goOffline();
    expect(await within(flow()).findByText('Sermon live')).toBeInTheDocument();
  });

  it('Decide later keeps the changes on the device and the strip in place, across a reload', async () => {
    const { store, goOnline, view } = setup({ offline: true, editingId: ACT.sermon, reply: conflict });
    await typeTitleOffline(store);
    goOnline();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Review offline changes' })).getByRole('radio', { name: /Your offline edit/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Decide later' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText(/1 needs your decision/)).toBeInTheDocument();
    await waitFor(async () => expect(Object.values((await store.loadDraft(MARA, 2291))?.review?.decisions ?? {})).toEqual(['mine']));

    view.unmount();
    const again = setup({ offline: false, store });
    expect(await screen.findByText(/1 needs your decision/)).toBeInTheDocument();
    expect(again.server.applyBatch).not.toHaveBeenCalled();
  });

  it('when syncing fails says nothing was lost and offers Try again, Copy and a confirmed Discard', async () => {
    const writeText = jest.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const { store, server: srv, goOnline } = setup({ offline: true, editingId: ACT.sermon });
    srv.applyBatch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await typeTitleOffline(store);
    goOnline();

    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const sheet = screen.getByRole('dialog', { name: 'Review offline changes' });
    expect(within(sheet).getByText(/Your offline changes could not be synced\./)).toBeInTheDocument();
    expect(within(sheet).getByText(/Nothing was lost\./)).toBeInTheDocument();
    expect((await store.loadDraft(MARA, 2291))?.fields).toHaveLength(1);

    fireEvent.click(within(sheet).getByRole('button', { name: 'Copy my changes' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('- Sermon · Title: Sermon part 3')));
    expect(await screen.findByText('Changes copied as text.')).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Discard my changes' }));
    const confirm = screen.getByRole('dialog', { name: 'Discard offline changes?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep them' }));
    expect((await store.loadDraft(MARA, 2291))?.fields).toHaveLength(1);

    fireEvent.click(within(sheet).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Offline changes synced.')).toBeInTheDocument();
    expect(srv.applyBatch).toHaveBeenCalledTimes(2);
    await waitFor(async () => expect(await store.loadDraft(MARA, 2291)).toBeNull());
  });

  it('lets Try again send what failed while a conflict card is still undecided', async () => {
    const mixed: Reply = (op) =>
      op.kind === 'saveField' && op.field === 'ACTIVITYTITLE'
        ? { status: 'conflict', itemId: ACT.sermon, field: 'ACTIVITYTITLE', theirs: 'Message', by: PAOLO }
        : { status: 'failed', reason: 'rock-error', error: 'Rock is busy.' };
    const { store, server: srv, goOnline } = setup({ offline: true, editingId: ACT.sermon, reply: mixed });
    await typeTitleOffline(store);
    fireEvent.change(within(editor()).getByLabelText('Duration in minutes'), { target: { value: '50' } });
    await waitFor(async () => expect((await store.loadDraft(MARA, 2291))?.fields).toHaveLength(2));
    goOnline();

    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const sheet = screen.getByRole('dialog', { name: 'Review offline changes' });
    expect(within(sheet).getByText('0 of 1 decided')).toBeInTheDocument();
    const tryAgain = within(sheet).getByRole('button', { name: 'Try again' });
    expect(tryAgain).toBeEnabled();
    srv.applyBatch.mockImplementation(async (ops: OfflineOp[]) => ({
      success: true,
      results: ops.map((op) => ({ opId: op.opId, result: saved(op) })),
    }));
    fireEvent.click(tryAgain);
    await waitFor(() => expect(srv.applyBatch).toHaveBeenCalledTimes(2));
    expect(srv.applyBatch.mock.calls[1][0]).toEqual([expect.objectContaining({ kind: 'saveField', field: 'DURATION', value: '50' })]);
  });

  it('saves a restore as sent before it goes out, and keeps that card on "mine" once it may have reached Rock', async () => {
    const gone: Reply = (op) => (op.kind === 'saveField' ? { status: 'failed', reason: 'not-found', error: 'gone' } : saved(op));
    const { store, server: srv, goOnline } = setup({ offline: true, editingId: ACT.sermon, reply: gone });
    await typeTitleOffline(store);
    goOnline();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const sheet = screen.getByRole('dialog', { name: 'Review offline changes' });
    fireEvent.click(within(sheet).getByRole('radio', { name: /Keep the activity with your change/ }));

    let onDevice: string[] | undefined;
    srv.applyBatch.mockImplementationOnce(async () => {
      onDevice = (await store.loadDraft(MARA, 2291))?.review?.restoring;
      throw new TypeError('Failed to fetch');
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Apply and sync' }));
    expect(await within(sheet).findByText(/Your decisions could not be synced./)).toBeInTheDocument();
    expect(onDevice).toHaveLength(1);

    fireEvent.click(within(sheet).getByRole('radio', { name: /Accept the deletion/ }));
    expect(within(sheet).getByRole('radio', { name: /Keep the activity with your change/ })).toHaveAttribute('aria-checked', 'true');
    await waitFor(async () => expect(Object.values((await store.loadDraft(MARA, 2291))?.review?.decisions ?? {})).toEqual(['mine']));
  });

  it('keeps a change typed while Apply and sync is on its way, on top of the decisions it records', async () => {
    const gone: Reply = (op) => (op.kind === 'saveField' ? { status: 'failed', reason: 'not-found', error: 'gone' } : saved(op));
    const { store, server: srv, goOnline, plan } = setup({ offline: true, editingId: ACT.sermon, reply: gone });
    await typeTitleOffline(store);
    goOnline();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const sheet = screen.getByRole('dialog', { name: 'Review offline changes' });
    fireEvent.click(within(sheet).getByRole('radio', { name: /Keep the activity with your change/ }));

    // Rock's plan is on its way back when the person types again.
    let answer!: (value: ServicePlan) => void;
    (srv.loadPlan as jest.Mock).mockImplementationOnce(() => new Promise<ServicePlan>((resolve) => (answer = resolve)));
    const batches = srv.applyBatch.mock.calls.length;
    fireEvent.click(within(sheet).getByRole('button', { name: 'Apply and sync' }));
    await waitFor(() => expect(srv.loadPlan).toHaveBeenCalled());
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon part 4' } });
    await act(async () => answer(plan));

    // The restore went out, and the newer title is neither lost nor overwritten on the device.
    await waitFor(() => expect(srv.applyBatch.mock.calls.length).toBeGreaterThan(batches));
    await waitFor(async () => {
      const sentValues = srv.applyBatch.mock.calls.flatMap(([ops]) => ops).map((op: OfflineOp) => (op.kind === 'saveField' ? op.value : null));
      const onDevice = ((await store.loadDraft(MARA, 2291))?.fields ?? []).map((f) => f.value);
      expect([...sentValues, ...onDevice]).toContain('Sermon part 4');
    });
  });

  it('keeps a value typed during a sync into a field that was held back as invalid, and sends it next', async () => {
    const plan = fixturePlan({ canEdit: true });
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    // Made offline: an emptied title (held back, it cannot be sent) and a valid change that is sent.
    let made = createDraft(MARA, plan.channelId, toCachedServicePlan(plan));
    made = recordField(made, { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: '', loaded: 'Sermon' });
    made = recordField(made, { itemId: ACT.mc2, field: 'LIGHTING', value: 'Haze', loaded: '' });
    await store.saveDraft(made);

    let answer!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    const { server: srv } = setup({ offline: false, store, plan, editingId: ACT.sermon });
    const real = srv.applyBatch.getMockImplementation()!;
    srv.applyBatch.mockImplementationOnce(async (ops: OfflineOp[]) => {
      await gate;
      return real(ops);
    });
    // The sync is on its way; the person fixes the title meanwhile.
    await waitFor(() => expect(srv.applyBatch).toHaveBeenCalledTimes(1));
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon, part 2' } });
    await act(async () => answer());

    await waitFor(() =>
      expect(srv.applyBatch.mock.calls.flatMap(([ops]) => ops)).toContainEqual(
        expect.objectContaining({ kind: 'saveField', field: 'ACTIVITYTITLE', baseValue: 'Sermon', value: 'Sermon, part 2' }),
      ),
    );
  });

  it('a change typed before a waiting review loads from the device goes out on the next sync', async () => {
    const plan = fixturePlan({ canEdit: true });
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    const waiting: OfflineDraft = {
      ...createDraft(MARA, plan.channelId, toCachedServicePlan(plan)),
      status: 'review',
      review: {
        synced: 0,
        others: 0,
        othersBy: [],
        cards: [{ id: 'f-1', kind: 'field', itemId: ACT.mc2, title: 'MC2', field: 'LIGHTING', fieldLabel: 'Lighting', mine: 'a', theirs: 'b' }],
        decisions: {},
        applied: [],
      },
    };
    await store.saveDraft(waiting);
    const realLoad = store.loadDraft.bind(store);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    store.loadDraft = async (...args) => {
      await gate;
      return realLoad(...args);
    };

    setup({ offline: true, store, plan, editingId: ACT.sermon });
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon part 3' } });
    await act(async () => release());

    await waitFor(async () => expect((await realLoad(MARA, 2291))?.fields.map((f) => f.value)).toEqual(['Sermon part 3']));
    expect((await realLoad(MARA, 2291))?.status).toBe('local');
  });

  it('keeps a field and a move made before the device copy finished loading, on top of that copy', async () => {
    const plan = fixturePlan({ canEdit: true });
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    const earlier = recordField(createDraft(MARA, plan.channelId, toCachedServicePlan(plan)), {
      itemId: ACT.mc2,
      field: 'LIGHTING',
      value: 'Warm wash',
      loaded: '',
    });
    await store.saveDraft(earlier);
    const realLoad = store.loadDraft.bind(store);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    store.loadDraft = async (...args) => {
      await gate;
      return realLoad(...args);
    };

    setup({ offline: true, store, plan, editingId: ACT.sermon });
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon part 3' } });
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Runsheet Huddle' }));
    fireEvent.click(
      within(screen.getByRole('menu', { name: 'More actions for Runsheet Huddle' })).getByRole('menuitem', { name: 'Move down' }),
    );
    await waitFor(() => expect(titles().slice(0, 2)).toEqual(['All-In Huddle', 'Runsheet Huddle']));
    // Nothing typed so far may replace the copy on the device before it has been read.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect((await realLoad(MARA, 2291))?.fields.map((f) => f.value)).toEqual(['Warm wash']);

    await act(async () => release());

    await waitFor(async () => {
      const stored = await realLoad(MARA, 2291);
      expect(stored?.fields.map((f) => [f.itemId, f.value]).sort()).toEqual(
        [
          [ACT.mc2, 'Warm wash'],
          [ACT.sermon, 'Sermon part 3'],
        ].sort(),
      );
      expect(stored?.moves).toEqual([expect.objectContaining({ itemId: 1, direction: 'down' })]);
    });
    expect(titles().slice(0, 2)).toEqual(['All-In Huddle', 'Runsheet Huddle']);
    expect(screen.getByText('Sermon part 3')).toBeInTheDocument();
  });

  it('keeps the device copy when an edit made before it loaded is taken back before it loads', async () => {
    const plan = fixturePlan({ canEdit: true });
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    await store.saveDraft(
      recordField(createDraft(MARA, plan.channelId, toCachedServicePlan(plan)), {
        itemId: ACT.mc2,
        field: 'LIGHTING',
        value: 'Warm wash',
        loaded: '',
      }),
    );
    const realLoad = store.loadDraft.bind(store);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    store.loadDraft = async (...args) => {
      await gate;
      return realLoad(...args);
    };

    setup({ offline: true, store, plan, editingId: ACT.sermon });
    const title = within(editor()).getByLabelText('Title');
    fireEvent.change(title, { target: { value: 'Sermon part 3' } });
    fireEvent.change(title, { target: { value: 'Sermon' } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => release());

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect((await realLoad(MARA, 2291))?.fields.map((f) => f.value)).toEqual(['Warm wash']);
  });

  it('Discard removes the changes only after confirming', async () => {
    const { store, server: srv, goOnline } = setup({ offline: true, editingId: ACT.sermon });
    srv.applyBatch.mockRejectedValue(new TypeError('Failed to fetch'));
    await typeTitleOffline(store);
    goOnline();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Review offline changes' })).getByRole('button', { name: 'Discard my changes' }),
    );
    const confirm = screen.getByRole('dialog', { name: 'Discard offline changes?' });
    expect(within(confirm).getByText('Your 1 offline change is removed from this device. Nothing was sent.')).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Discard 1 change' }));
    expect(await screen.findByText('Offline changes discarded.')).toBeInTheDocument();
    await waitFor(async () => expect(await store.loadDraft(MARA, 2291)).toBeNull());
  });

  it('a discard confirmed while Try again is on its way stays discarded when the sync fails again', async () => {
    const { store, server: srv, goOnline } = setup({ offline: true, editingId: ACT.sermon });
    srv.applyBatch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await typeTitleOffline(store);
    goOnline();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    const sheet = screen.getByRole('dialog', { name: 'Review offline changes' });

    fireEvent.click(within(sheet).getByRole('button', { name: 'Discard my changes' }));
    let fail: (err: Error) => void = () => undefined;
    srv.applyBatch.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(srv.applyBatch).toHaveBeenCalledTimes(2));
    expect(within(sheet).getByRole('button', { name: 'Discard my changes' })).toBeDisabled();

    fireEvent.click(within(screen.getByRole('dialog', { name: 'Discard offline changes?' })).getByRole('button', { name: 'Discard 1 change' }));
    expect(await screen.findByText('Offline changes discarded.')).toBeInTheDocument();
    await act(async () => {
      fail(new TypeError('Failed to fetch'));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(await store.loadDraft(MARA, 2291)).toBeNull();
    expect(screen.queryByText(/could not be synced/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument();
  });

  it('when edit access changed offline, sends nothing else and offers copy or discard', async () => {
    const refused = { status: 'failed' as const, reason: 'unauthorized' as const, error: 'No edit access.' };
    const { store, server: srv, goOnline } = setup({ offline: true, editingId: ACT.sermon });
    srv.applyBatch.mockImplementation(async (ops: OfflineOp[]) => ({
      success: false,
      error: 'No edit access.',
      results: ops.map((op) => ({ opId: op.opId, result: refused })),
    }));
    await typeTitleOffline(store);
    goOnline();

    expect(
      await screen.findByText('Your edit access changed while you were offline. Your offline changes were not sent.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Not sent/ })).toBeInTheDocument();
    expect(srv.loadPlan).not.toHaveBeenCalled();
    expect(srv.saveField).not.toHaveBeenCalled();
    // No editing while access is in doubt.
    expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Options' }));
    const sheet = screen.getByRole('dialog', { name: 'Offline changes not sent' });
    expect(within(sheet).getByText(/Your 1 offline change was not sent, and the plan others see is unchanged\./)).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Copy my changes' })).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Discard my changes' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Discard offline changes?' })).getByRole('button', { name: 'Discard 1 change' }),
    );
    await waitFor(async () => expect(await store.loadDraft(MARA, 2291)).toBeNull());
    expect(srv.applyBatch).toHaveBeenCalledTimes(1);
  });
});

describe('offline reading copy', () => {
  it('keeps the last confirmed plan for this person and campus, never the preacher notes', async () => {
    const store = new OfflineStore(createMemoryArea());
    const plan = fixturePlan({ canEdit: true, entitled: true });
    setup({ offline: false, store, plan });
    await waitFor(async () => expect(await store.loadPlan(MARA, plan.channelId)).not.toBeNull());
    const cached = await store.loadPlan(MARA, plan.channelId);
    expect(cached).toMatchObject({ title: 'Sunday Service', confirmedAt: plan.loadedAt });
    expect(JSON.stringify(cached)).not.toContain('rooted-3.pdf');
    expect(await store.loadPlan({ ...MARA, campus: 'BNE' }, plan.channelId)).toBeNull();
  });

  it("clears another person's copy before keeping this one", async () => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(777);
    await store.savePlan(
      { personId: 777, campus: 'MNL' },
      { channelId: 1, plan: fixturePlan({ canEdit: false, channelId: 1 }), title: 'X', sub: '', songs: {}, confirmedAt: '' },
    );
    setup({ offline: false, store });
    await waitFor(async () => expect(await store.currentPersonId()).toBe(MARA.personId));
    expect(await store.listPlans(777)).toEqual([]);
  });

  it('shows viewers the offline strip with team views still working', async () => {
    const plan = fixturePlan({ canEdit: false });
    setup({ offline: true, plan });
    expect(await screen.findByText(/Team views still work\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /More actions for/ })).not.toBeInTheDocument();
  });
});

afterEach(async () => {
  await act(async () => undefined);
});
