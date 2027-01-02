/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { DRAFT_DB_NAME, openDraftDevice, type DraftDevice } from '../device/store';
import { isAppOutdated, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { createDraftController, useRunsheetDraft, type DraftControllerOptions } from '../useRunsheetDraft';
import type { DraftOp } from '../model';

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

  it('takes changes and saves when the device never answers, and says nothing is kept (issue 559)', async () => {
    jest.useFakeTimers();
    try {
      const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => saved(input));
      const controller = createDraftController({ plan, identity: MARA, view: 'table', send, device: () => new Promise<DraftDevice>(() => undefined) });
      void controller.load();
      await jest.advanceTimersByTimeAsync(4_000);
      expect(controller.apply(EDIT)).toBe(false);
      await jest.advanceTimersByTimeAsync(1_500);
      expect(controller.getSnapshot().deviceError).toBe('failed');
      expect(controller.apply(EDIT)).toBe(true);
      const save = controller.save();
      await jest.advanceTimersByTimeAsync(100);
      await save;
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not lay a copy read too late over what was typed since (issue 559)', async () => {
    const world = await ready();
    world.controller.apply(EDIT);
    await world.controller.written();
    jest.useFakeTimers();
    try {
      let answer = (_: DraftDevice) => undefined as void;
      const legacy = jest.fn(async () => null);
      const next = world.make({ legacy, device: () => new Promise<DraftDevice>((resolve) => (answer = resolve)) });
      void next.load();
      await jest.advanceTimersByTimeAsync(5_500);
      expect(next.apply(AUDIO)).toBe(true);
      jest.useRealTimers();
      answer(world.device);
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(next.getSnapshot().found).toBeNull();
      expect(Object.keys(next.getSnapshot().draft.edits.cells)).toEqual([`${ACT.mc2}|AUDIO`]);
      expect(next.getSnapshot().deviceError).toBe('failed');
      expect(legacy).not.toHaveBeenCalled();
      // The copy itself is as it was, for the next visit.
      expect(Object.keys((await world.kept())!.draft.edits.cells)).toEqual([`${ACT.mc1}|DURATION`]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('tells the caller when the browser gives no storage', async () => {
    const { controller } = await ready({ device: () => openDraftDevice(createFakeIndexedDb({ refuse: true })) });
    controller.apply(EDIT);
    await controller.written();
    expect(controller.getSnapshot().deviceError).toBe('blocked');
  });

  it('calls the draft kept only once the device has taken it, and not after a write that did not work', async () => {
    const { controller, factory } = await ready();
    // Nothing typed, so nothing to lose.
    expect(controller.getSnapshot().kept).toBe(true);
    controller.apply(EDIT);
    expect(controller.getSnapshot().kept).toBe(false);
    await controller.written();
    expect(controller.getSnapshot().kept).toBe(true);

    factory.failWrites = true;
    controller.apply(AUDIO);
    await controller.written();
    expect(controller.getSnapshot().kept).toBe(false);
    factory.failWrites = false;
    controller.undo();
    await controller.written();
    expect(controller.getSnapshot().kept).toBe(true);

    // Emptied: the next change waits for its own answer.
    controller.drop();
    await controller.written();
    controller.apply(EDIT);
    expect(controller.getSnapshot().kept).toBe(false);
  });

  it('never calls a draft kept where there is no storage, or none for this person', async () => {
    const { controller } = await ready({ device: () => openDraftDevice(createFakeIndexedDb({ refuse: true })) });
    expect(controller.getSnapshot().kept).toBe(false);
    controller.apply(EDIT);
    await controller.written();
    expect(controller.getSnapshot().kept).toBe(false);
    // Removing answers ok where there is nothing to remove: that is no storage still.
    controller.drop();
    await controller.written();
    expect(controller.getSnapshot()).toMatchObject({ kept: false, deviceError: 'blocked' });
    expect((await ready({ identity: null })).controller.getSnapshot().kept).toBe(false);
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

  it('takes a Save from a tab older than the app as not sent, and offers the draft again after the reload (issue 795)', async () => {
    resetAppUpdateForTests();
    const world = await ready();
    world.send.mockRejectedValueOnce(new UnrecognizedActionError('gone'));
    world.controller.apply(EDIT);
    expect(await world.controller.save()).toBeNull();
    await world.controller.written();
    expect(isAppOutdated()).toBe(true);
    resetAppUpdateForTests();
    expect(world.controller.getSnapshot()).toMatchObject({ saving: false, outcome: { status: 'failed', outdated: true, error: 'Nothing was changed. Reload the page first.' } });
    expect(world.controller.getSnapshot().draft.unanswered).toEqual([]);
    expect((await world.kept())!.draft.edits.cells[`${ACT.mc1}|DURATION`]).not.toHaveProperty('sent');

    const reloaded = world.make();
    await reloaded.load();
    expect(reloaded.getSnapshot().found?.draft.edits.cells[`${ACT.mc1}|DURATION`]).toMatchObject({ value: '4' });
  });

  it('does not say nothing was changed when an earlier Save got no answer (issue 795)', async () => {
    const world = await ready();
    world.send.mockRejectedValueOnce(new Error('network')).mockRejectedValueOnce(new UnrecognizedActionError('gone'));
    world.controller.apply(EDIT);
    await world.controller.save();
    await world.controller.save();
    resetAppUpdateForTests();
    expect(world.controller.getSnapshot().outcome).toEqual({ status: 'failed', outdated: true });
    expect(world.controller.getSnapshot().draft.unanswered).not.toEqual([]);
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

describe('useRunsheetDraft', () => {
  const options = (device: DraftDevice) => ({ plan, identity: MARA, view: 'cards' as const, send: jest.fn(), device });

  it('leaves the device alone for a person whose draft is not kept', async () => {
    const device = await openDraftDevice(createFakeIndexedDb());
    const load = jest.spyOn(device, 'load');
    const save = jest.spyOn(device, 'save');
    const remove = jest.spyOn(device, 'remove');
    const opts = { ...options(device), identity: null };
    const hook = renderHook(() => useRunsheetDraft(opts));
    act(() => void hook.result.current.controller.apply(EDIT));
    await hook.result.current.controller.written();
    for (const call of [load, save, remove]) expect(call).not.toHaveBeenCalled();
  });

  it('shows the draft, its count and its marks, and keeps it on the device', async () => {
    const device = await openDraftDevice(createFakeIndexedDb());
    const opts = options(device);
    const hook = renderHook(() => useRunsheetDraft(opts));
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
