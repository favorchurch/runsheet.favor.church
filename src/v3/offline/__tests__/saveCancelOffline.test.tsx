/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { saveDraft as sendSaveDraft } from '@/server-actions/v3/plan/saveDraft';
import { openDraftDevice } from '@/v3/draft/device/store';
import { UNDO_TOAST_MS } from '@/v3/draft/ui/DiscardedToast';
import { saveUnsaved, unsavedKey } from '@/v3/sync/unsavedStore';
import { field, openEditorOn, press, stored, type } from '@/v3/workspace/__fixtures__/cardsDraft';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createFakeIndexedDb } from '../__fixtures__/fakeIndexedDb';
import { createDraft, recordField } from '../draft';
import { OfflinePage } from '../OfflinePage';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { createMemoryArea, getOfflineStore, OfflineStore, toCachedServicePlan } from '../store';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('../styles', () => ({}));
jest.mock('../store', () => ({ ...jest.requireActual('../store'), getOfflineStore: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({ saveDraft: jest.fn() }));

/* Runsheet 542, offline: the draft goes on, and nothing is sent without the press. */

const MARA = { personId: 4021, campus: 'MNL' };
const plan = fixturePlan({ canEdit: true });
const HISTORY = { recorded: false, reason: 'unchanged' } as const;
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
const saveButton = () => within(document.querySelector<HTMLElement>('.v3-ed')!).getByRole('button', { name: 'Save' });

beforeEach(() => window.localStorage.clear());

async function setup({ offline, store = new OfflineStore(createMemoryArea()) }: { offline: boolean; store?: OfflineStore }) {
  const device = await openDraftDevice(createFakeIndexedDb());
  const server: OfflineServer & { applyBatch: jest.Mock; saveField: jest.Mock } = {
    saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: HISTORY })),
    actions: fixtureActions(plan),
    applyBatch: jest.fn(async () => ({ success: true, results: [] })),
    loadPlan: jest.fn(async () => plan),
  };
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  const props = {
    plan,
    title: 'Sunday Service',
    sub: 'Sun 13 Dec · Manila',
    identity: MARA,
    server,
    store,
    draft: { identity: MARA, device, send },
    debounceMs: 5,
  };
  const at = (away: boolean) => <OfflineWorkspace {...props} offline={away} />;
  const view = render(at(offline));
  await tick();
  return { device, server, send, store, goOnline: () => view.rerender(at(false)), goOffline: () => view.rerender(at(true)) };
}

async function withOldChanges() {
  const store = new OfflineStore(createMemoryArea());
  await store.ensureIdentity(MARA.personId);
  const old = createDraft(MARA, plan.channelId, toCachedServicePlan(plan));
  await store.saveDraft(recordField(old, { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', loaded: 'Sermon' }));
  return store;
}

describe('offline with Save and Cancel', () => {
  it('keeps editing on, holds Save off, and sends nothing when the connection returns', async () => {
    const w = await setup({ offline: true });
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    expect(field('Title')).toHaveValue('MC2 and offering');
    await waitFor(() => expect(screen.getByText('Offline. Kept on this device.')).toBeInTheDocument());
    expect(saveButton()).toBeDisabled();
    await waitFor(async () => expect(await w.device.load(MARA, plan.channelId)).not.toBeNull());

    w.goOnline();
    await tick();
    expect(saveButton()).toBeEnabled();
    expect(w.send).not.toHaveBeenCalled();
    expect(w.server.saveField).not.toHaveBeenCalled();
    expect(w.server.applyBatch).not.toHaveBeenCalled();
    press('Save');
    await waitFor(() => expect(w.send).toHaveBeenCalledTimes(1));
  });

  it('shows no offline strip and no restore banner', async () => {
    saveUnsaved(window.localStorage, unsavedKey(MARA.personId, plan.channelId), [{ itemId: ACT.mc1, field: 'DURATION', value: '4', base: null }]);
    const w = await setup({ offline: true });
    expect(screen.queryByText(/Offline\. Showing what was last confirmed/)).toBeNull();
    w.goOnline();
    await tick();
    expect(screen.queryByRole('button', { name: 'Restore unsaved changes' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Pick up your unsaved changes?', hidden: true })).toHaveTextContent('1 change to this runsheet');
  });

  it('offers the older offline changes in the draft dialog, and never syncs them itself', async () => {
    const store = await withOldChanges();
    const w = await setup({ offline: false, store });
    const dialog = await screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' });
    expect(dialog).toHaveTextContent('1 change to this runsheet');
    await tick();
    expect(w.server.applyBatch).not.toHaveBeenCalled();
    expect(w.send).not.toHaveBeenCalled();
    expect(await store.loadDraft(MARA, plan.channelId)).toBeNull();
  });

  it('holds Undo off offline in Cards, where a step would be sent by itself later', async () => {
    const w = await setup({ offline: false });
    // The answer names what it stored, which is what Undo in Cards steps back.
    w.send.mockImplementationOnce(async (input) => ({
      ...stored(input),
      changes: [{ kind: 'field', itemId: ACT.mc2, field: 'ACTIVITYTITLE', fieldKind: 'text', before: 'MC2', after: 'MC2 and offering', title: 'MC2' }] as never,
    }));
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    press('Save');
    const undo = () => screen.getByRole('button', { name: 'Undo' });
    await waitFor(() => expect(undo()).toBeEnabled());
    w.goOffline();
    await tick();
    expect(undo()).toBeDisabled();
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    w.goOnline();
    await tick();
    expect(w.server.saveField).not.toHaveBeenCalled();
    expect(undo()).toBeEnabled();
  });
});

describe('the offline page with Save and Cancel', () => {
  it.each([
    ['opens the real page at once after a Save that stored everything', false],
    ['stays on what a Save kept back (issue 559)', true],
  ])('%s', async (_name, partly) => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    await store.savePlan(MARA, { channelId: plan.channelId, plan, title: 'Sunday Service', sub: 'Manila', songs: {}, confirmedAt: plan.loadedAt });
    jest.mocked(getOfflineStore).mockResolvedValue(store);
    jest.mocked(sendSaveDraft).mockImplementation(async (input) => {
      const all = stored(input) as Extract<SaveDraftResult, { items: unknown }>;
      if (!partly) return all;
      return { ...all, status: 'partial', items: all.items.map((item) => (item.target.kind === 'field' && item.target.field === 'DURATION' ? { ...item, state: 'not-stored' as const } : item)) };
    });
    window.history.replaceState(null, '', `/services/${plan.channelId}`);
    render(<OfflinePage />);
    await screen.findByRole('list', { name: 'Service flow' });
    await tick();
    const said = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const reloads = () => said.mock.calls.filter((call) => String(call[0]).includes('Not implemented: navigation')).length;
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    type('Duration', '9');
    act(() => void window.dispatchEvent(new Event('online')));
    await tick();
    expect(reloads()).toBe(0);
    press('Save');
    await waitFor(() => expect(sendSaveDraft).toHaveBeenCalled());
    await tick();
    expect(reloads()).toBe(partly ? 0 : 1);
    if (partly) expect(field('Duration')).toHaveValue('9');
    said.mockRestore();
  });

  it('stays on an open draft when the connection returns, and turns Save on', async () => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    await store.savePlan(MARA, {
      channelId: plan.channelId,
      plan,
      title: 'Sunday Service',
      sub: 'Manila',
      songs: {},
      confirmedAt: plan.loadedAt,
    });
    jest.mocked(getOfflineStore).mockResolvedValue(store);
    window.history.replaceState(null, '', `/services/${plan.channelId}`);
    render(<OfflinePage />);
    await screen.findByRole('list', { name: 'Service flow' });
    await tick();
    openEditorOn('MC2');
    type('Title', 'MC2 and offering');
    expect(saveButton()).toBeDisabled();
    await tick();
    act(() => void window.dispatchEvent(new Event('online')));
    await tick();
    expect(saveButton()).toBeEnabled();
    expect(field('Title')).toHaveValue('MC2 and offering');

    act(() => void window.dispatchEvent(new Event('offline')));
    await tick();
    expect(saveButton()).toBeDisabled();
    act(() => void window.dispatchEvent(new Event('online')));
    await tick();

    // jsdom cannot load a page: it says so when a reload is asked for.
    const said = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const reloads = () => said.mock.calls.filter((call) => String(call[0]).includes('Not implemented: navigation')).length;
    jest.useFakeTimers();
    press('Cancel');
    // Its Undo is still offered: the page stays.
    act(() => void jest.advanceTimersByTime(UNDO_TOAST_MS - 1_000));
    expect(reloads()).toBe(0);
    act(() => void jest.advanceTimersByTime(2_000));
    expect(reloads()).toBe(1);
    jest.useRealTimers();
    said.mockRestore();
  });
});
