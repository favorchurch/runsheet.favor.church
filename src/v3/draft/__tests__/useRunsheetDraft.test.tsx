/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { DRAFT_DB_NAME, openDraftDevice, type DraftDevice } from '../device/store';
import { SAVE_CANCEL_ON, SaveCancelProvider } from '../switch';
import { createDraftController, useRunsheetDraft, type DraftControllerOptions } from '../useRunsheetDraft';
import { draftCellMarks, draftConflicts, type DraftOp } from '../model';

const MARA = { personId: 4021, campus: 'MNL' };
const plan = fixturePlan({ canEdit: true });
const EDIT: DraftOp = { kind: 'set', id: ACT.mc1, field: 'DURATION', value: '4' };
const AUDIO: DraftOp = { kind: 'set', id: ACT.mc2, field: 'AUDIO', value: 'Handheld 3' };
const later = (minutes: number) => ({
  ...plan,
  loadedAt: '2026-12-13T02:00:00.000Z',
  activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, durationMinutes: minutes } : a)),
});

const saved = (input: SaveDraftInput): SaveDraftResult => ({
  status: 'saved',
  items: input.fields.map((f) => ({ target: { kind: 'field', itemId: f.itemId, field: f.field }, state: 'stored' })),
  conflicts: [],
  newIds: {},
  changes: [],
  history: { recorded: true },
});

async function setup(patch: Partial<DraftControllerOptions<typeof plan>> = {}) {
  const factory = createFakeIndexedDb();
  const device = await openDraftDevice(factory);
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => saved(input));
  const make = (more: Partial<DraftControllerOptions<typeof plan>> = {}) =>
    createDraftController({ plan, identity: MARA, view: 'table', send, device: async () => device, ...patch, ...more });
  const kept = () => device.load(MARA, plan.channelId);
  return { factory, device, send, make, kept };
}

async function ready(options?: Partial<DraftControllerOptions<typeof plan>>) {
  const world = await setup(options);
  const controller = world.make();
  await controller.load();
  return { ...world, controller };
}

describe('the draft controller', () => {
  it('writes the draft to the device at every change, and sends nothing', async () => {
    const { controller, kept, send } = await ready();
    const steps = [() => controller.apply(EDIT), () => controller.apply(AUDIO), () => controller.undo(), () => controller.redo()];
    for (const [i, step] of steps.entries()) {
      expect(step()).toBe(true);
      await controller.written();
      expect(Object.keys((await kept())!.draft.edits.cells)).toHaveLength([1, 2, 1, 2][i]);
    }
    controller.drop();
    await controller.written();
    expect(await kept()).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('takes no change before the device copy is read, so it cannot be overwritten', async () => {
    const world = await setup();
    const controller = world.make();
    expect(controller.apply(EDIT)).toBe(false);
    await controller.load();
    expect(controller.apply(EDIT)).toBe(true);
  });

  it('offers a kept draft again, and takes no change until it is answered', async () => {
    const world = await ready();
    world.controller.apply(EDIT);
    await world.controller.written();

    const next = world.make({ view: 'cards' });
    await next.load();
    expect(next.getSnapshot().found).toMatchObject({ view: 'table' });
    expect(next.apply(AUDIO)).toBe(false);
    next.continueFound();
    expect(next.getSnapshot().found).toBeNull();
    expect(Object.keys(next.getSnapshot().draft.edits.cells)).toEqual([`${ACT.mc1}|DURATION`]);
    await next.written();
    expect((await world.kept())?.view).toBe('table');
    expect(world.send).not.toHaveBeenCalled();
  });

  it('removes a kept draft that is discarded', async () => {
    const world = await ready();
    world.controller.apply(EDIT);
    await world.controller.written();
    const next = world.make();
    await next.load();
    next.discardFound();
    await next.written();
    expect(await world.kept()).toBeNull();
  });

  it('tells the caller when the device does not take a write', async () => {
    const { controller, factory } = await ready();
    factory.failWrites = true;
    controller.apply(EDIT);
    await controller.written();
    expect(controller.getSnapshot().deviceError).toBe('failed');
    factory.failWrites = false;
    controller.apply(AUDIO);
    await controller.written();
    expect(controller.getSnapshot().deviceError).toBeNull();
  });

  it('tells the caller when the browser gives no storage', async () => {
    const { controller } = await ready({ device: () => openDraftDevice(createFakeIndexedDb({ refuse: true })) });
    controller.apply(EDIT);
    await controller.written();
    expect(controller.getSnapshot().deviceError).toBe('blocked');
  });

  it('keeps nothing for a person with no identity', async () => {
    const { controller, factory } = await ready({ identity: null });
    expect(controller.apply(EDIT)).toBe(true);
    await controller.written();
    expect(factory.raw(DRAFT_DB_NAME)).not.toContain('DURATION');
  });

  it('sends once on Save, holds every change until the answer, and then clears the device', async () => {
    const world = await ready();
    let answer: (result: SaveDraftResult) => void = () => undefined;
    world.send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    world.controller.apply(EDIT);
    const saving = world.controller.save();
    expect(world.controller.apply(AUDIO)).toBe(false);
    expect(await world.controller.save()).toBeNull();
    // A newer plan waits for the answer.
    world.controller.setPlan(later(50));
    expect(world.controller.getSnapshot().plan.loadedAt).toBe(plan.loadedAt);

    answer(saved(world.send.mock.calls[0][0]));
    await saving;
    await world.controller.written();
    expect(world.send).toHaveBeenCalledTimes(1);
    expect(world.controller.getSnapshot()).toMatchObject({ saving: false, outcome: { status: 'saved' } });
    expect(world.controller.getSnapshot().plan.loadedAt).toBe('2026-12-13T02:00:00.000Z');
    expect(await world.kept()).toBeNull();
  });

  it('does not let the same read, handed over again, undo what was stored', async () => {
    const { controller } = await ready();
    controller.apply(EDIT);
    await controller.save();
    controller.setPlan({ ...plan });
    expect(controller.getSnapshot().plan.activities.find((a) => a.id === ACT.mc1)?.durationMinutes).toBe(4);
  });

  it('keeps the draft, marked as sent, when no answer comes', async () => {
    const world = await ready();
    world.send.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    world.controller.apply(EDIT);
    expect(await world.controller.save()).toBeNull();
    await world.controller.written();
    expect(world.controller.getSnapshot().outcome).toEqual({ status: 'failed' });
    expect((await world.kept())!.draft.edits.cells[`${ACT.mc1}|DURATION`]).toMatchObject({ value: '4', sent: '4' });

    // Try again sends the same draft under the same key.
    await world.controller.save();
    expect(world.send.mock.calls[1][0].saveKey).toBe(world.send.mock.calls[0][0].saveKey);
  });

  it('keeps the draft as it was when the server refused it', async () => {
    const world = await ready();
    world.send.mockResolvedValueOnce({ status: 'failed', reason: 'unauthorized', error: 'You can no longer edit this runsheet.' });
    world.controller.apply(EDIT);
    await world.controller.save();
    await world.controller.written();
    expect(world.controller.getSnapshot().outcome).toEqual({ status: 'failed', error: 'You can no longer edit this runsheet.' });
    expect((await world.kept())!.draft.edits.cells[`${ACT.mc1}|DURATION`]).not.toHaveProperty('sent');
  });

  it('sends nothing while something cannot be saved or waits for a pick', async () => {
    const world = await ready();
    world.controller.apply({ kind: 'set', id: ACT.mc1, field: 'DURATION', value: 'abc' });
    expect(await world.controller.save()).toBeNull();
    world.controller.undo();
    world.controller.apply({ kind: 'set', id: ACT.sermon, field: 'DURATION', value: '40' });
    world.controller.setPlan(later(50));
    expect(await world.controller.save()).toBeNull();
    expect(world.send).not.toHaveBeenCalled();
  });
});

describe('how a Save ended', () => {
  const rest = { conflicts: [], newIds: {}, changes: [], history: { recorded: true } };

  it('reports a partial Save, and a change stored once is a new one after a reload', async () => {
    const world = await ready();
    world.send.mockResolvedValueOnce({
      ...rest,
      status: 'partial',
      items: [
        { target: { kind: 'field', itemId: ACT.mc1, field: 'DURATION' }, state: 'stored' },
        { target: { kind: 'field', itemId: ACT.mc2, field: 'AUDIO' }, state: 'not-stored' },
      ],
    });
    world.controller.apply(EDIT);
    world.controller.apply(AUDIO);
    await world.controller.save();
    await world.controller.written();
    expect(world.controller.getSnapshot().outcome).toEqual({ status: 'partial', stored: 1, notStored: 1 });
    const kept = (await world.kept())!.draft;
    expect(Object.keys(kept.edits.cells)).toEqual([`${ACT.mc2}|AUDIO`]);
    expect(kept.errors).toEqual({ [`field|${ACT.mc2}|AUDIO`]: 'Not saved' });

    const next = world.make();
    await next.load();
    next.continueFound();
    next.apply(EDIT);
    await next.save();
    const second = world.send.mock.calls[1][0];
    expect(second.saveKey).toBe(world.send.mock.calls[0][0].saveKey);
    expect(second.fields).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'DURATION', edit: 1 })]));
  });

  it('reports a review, and marks what the server refused', async () => {
    const world = await ready();
    const target = { kind: 'field' as const, itemId: ACT.mc1, field: 'DURATION' };
    world.send.mockResolvedValueOnce({
      ...rest,
      status: 'review',
      items: [{ target, state: 'review' }],
      conflicts: [{ kind: 'value', target, itemId: ACT.mc1, field: 'DURATION', yours: '4', theirs: '6', by: null }],
    });
    world.controller.apply(EDIT);
    await world.controller.save();
    const { outcome, plan: stood, draft } = world.controller.getSnapshot();
    expect(outcome).toEqual({ status: 'review' });
    const [asked] = draftConflicts(stood, draft);
    expect(world.controller.resolve(asked, 'theirs')).toBe(true);

    world.send.mockResolvedValueOnce({
      status: 'failed',
      reason: 'rejected',
      error: 'Too long.',
      target: { kind: 'field', itemId: ACT.mc2, field: 'AUDIO' },
    });
    world.controller.apply(AUDIO);
    await world.controller.save();
    const after = world.controller.getSnapshot();
    expect(draftCellMarks(after.plan, after.draft).get(`${ACT.mc2}|AUDIO`)).toBe('notSaved');
  });

  it('writes a view switch and a newer plan to the device, keeping when the draft was changed', async () => {
    const world = await ready();
    world.controller.apply(EDIT);
    await world.controller.written();
    const changedAt = (await world.kept())!.updatedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));

    world.controller.setView('cards');
    await world.controller.written();
    expect(await world.kept()).toMatchObject({ view: 'cards', updatedAt: changedAt });

    world.controller.setPlan({
      ...plan,
      loadedAt: '2026-12-13T02:00:00.000Z',
      activities: plan.activities.map((a) => (a.id === ACT.mc1 ? { ...a, durationMinutes: 4 } : a)),
    });
    await world.controller.written();
    expect(await world.kept()).toBeNull();
  });
});

describe('useRunsheetDraft', () => {
  const options = (device: DraftDevice) => ({ plan, identity: MARA, view: 'cards' as const, send: jest.fn(), device });

  it('is off by default: the device is not touched', async () => {
    expect(SAVE_CANCEL_ON).toBe(false);
    const factory = createFakeIndexedDb();
    const device = await openDraftDevice(factory);
    const load = jest.spyOn(device, 'load');
    const save = jest.spyOn(device, 'save');
    const remove = jest.spyOn(device, 'remove');
    const hook = renderHook(() => useRunsheetDraft(options(device)));
    act(() => void hook.result.current.controller.apply(EDIT));
    await hook.result.current.controller.written();
    for (const call of [load, save, remove]) expect(call).not.toHaveBeenCalled();
  });

  it('shows the draft, its count and its marks, and keeps it on the device when on', async () => {
    const device = await openDraftDevice(createFakeIndexedDb());
    const opts = options(device);
    const wrapper = ({ children }: { children: ReactNode }) => <SaveCancelProvider value>{children}</SaveCancelProvider>;
    const hook = renderHook(() => useRunsheetDraft(opts), { wrapper });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    act(() => void hook.result.current.controller.apply(EDIT));
    expect(hook.result.current.count).toBe(1);
    expect(hook.result.current.shownPlan.activities.find((a) => a.id === ACT.mc1)?.durationMinutes).toBe(4);
    expect(hook.result.current.cellMarks.get(`${ACT.mc1}|DURATION`)).toBe('changed');
    expect(hook.result.current.canUndo).toBe(true);
    await act(() => hook.result.current.controller.written());
    expect((await device.load(MARA, plan.channelId))?.view).toBe('cards');
  });
});
