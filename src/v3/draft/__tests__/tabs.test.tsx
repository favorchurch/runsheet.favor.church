/**
 * @jest-environment jsdom
 */
import { waitFor } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { offlineKey } from '@/v3/offline/store';
import { resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { openDraftDevice } from '../device/store';
import { readLostChanges } from '../lost';
import type { DraftOp } from '../model';
import type { TabChannel } from '../tabs';
import { createDraftController } from '../useRunsheetDraft';

// Loaded when called: with the change's source taken away, a test then fails as a test, not as a file that cannot load.
const createDraftTabs = (...args: Parameters<typeof import('../tabs').createDraftTabs>) => jest.requireActual<typeof import('../tabs')>('../tabs').createDraftTabs(...args);

const MARA = { personId: 4021, campus: 'MNL' };
const plan = fixturePlan({ canEdit: true });
const EDIT: DraftOp = { kind: 'set', id: ACT.mc1, field: 'DURATION', value: '4' };
const AUDIO: DraftOp = { kind: 'set', id: ACT.mc2, field: 'AUDIO', value: 'Handheld 3' };
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

const saved = (input: SaveDraftInput): SaveDraftResult => ({
  status: 'saved',
  items: input.fields.map((f) => ({ target: { kind: 'field', itemId: f.itemId, field: f.field }, state: 'stored' })),
  conflicts: [],
  newIds: {},
  changes: [],
  history: { recorded: true },
});

/** The tabs of one browser: what one posts the others hear, and one lock per name. `deaf` hears nothing. */
function browser() {
  const pages: Array<Set<(event: Event) => void>> = [];
  const queues = new Map<string, Promise<unknown>>();
  const locks = {
    request<T>(name: string, work: () => Promise<T>): Promise<T> {
      const next = (queues.get(name) ?? Promise.resolve()).catch(() => undefined).then(work);
      queues.set(name, next);
      return next;
    },
  };
  return (id: string, deaf = false) => {
    const own = new Set<(event: Event) => void>();
    pages.push(own);
    const channel = {
      postMessage: (data: unknown) => {
        for (const other of pages) if (other !== own) for (const hear of other) setTimeout(() => hear({ data } as unknown as Event), 0);
      },
      addEventListener: (_type: string, hear: (event: Event) => void) => void (deaf || own.add(hear)),
      removeEventListener: (_type: string, hear: (event: Event) => void) => void own.delete(hear),
    };
    return createDraftTabs(channel as unknown as TabChannel, locks, id);
  };
}

async function world() {
  const device = await openDraftDevice(createFakeIndexedDb());
  const tab = browser();
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => saved(input));
  const page = async (id: string, deaf = false) => {
    const controller = createDraftController({ plan, identity: MARA, view: 'table', send, device: async () => device, tabs: tab(id, deaf) });
    controller.listen();
    await controller.load();
    return controller;
  };
  const cells = async () => Object.keys((await device.load(MARA, plan.channelId))?.draft.edits.cells ?? {});
  return { device, send, page, cells, tab };
}

it('is not written back by a tab that held it once someone who lost edit access deleted it (issue 555)', async () => {
  const w = await world();
  const holder = await w.page('one');
  holder.apply(EDIT);
  await tick();
  const lost = (await readLostChanges({ ...plan, canEdit: false }, MARA, w.device, undefined, w.tab('two')))!;
  expect(await lost.remove()).toBe(true);
  // It writes its draft again: at once, before the notices are in, and after them.
  holder.setView('cards');
  await tick();
  holder.setView('table');
  await tick();
  expect(await w.cells()).toEqual([]);
  await holder.save();
  expect(w.send).not.toHaveBeenCalled();
});

it('a draft another tab took during the Save does not come back when the tab is older than the app', async () => {
  const w = await world();
  const holder = await w.page('one');
  holder.apply(EDIT);
  await tick();
  w.send.mockImplementationOnce(async () => {
    w.tab('two').post(offlineKey(MARA, plan.channelId), 'taken');
    await tick();
    throw new UnrecognizedActionError('gone');
  });
  await holder.save();
  resetAppUpdateForTests();
  expect(holder.getSnapshot()).toMatchObject({ moved: true, saving: false });
  expect(Object.keys(holder.getSnapshot().draft.edits.cells)).toEqual([]);
});

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof world>>['page']>>;
const write = async (controller: Page, op: DraftOp) => {
  expect(controller.apply(op)).toBe(true);
  await controller.written();
  await tick();
};

describe('two tabs of one runsheet', () => {
  it('the second is offered the draft, and after Continue the first stops and only the second sends', async () => {
    const { page, send, cells } = await world();
    const first = await page('a');
    await write(first, EDIT);
    const second = await page('b');
    expect(second.getSnapshot().found).not.toBeNull();
    expect(second.apply(AUDIO)).toBe(false);

    await second.continueFound();
    await tick();
    expect(first.getSnapshot()).toMatchObject({ moved: true, found: null });
    expect(Object.keys(first.getSnapshot().draft.edits.cells)).toEqual([]);
    expect(first.apply(AUDIO)).toBe(false);
    expect(await first.save()).toBeNull();
    expect(await cells()).toEqual([`${ACT.mc1}|DURATION`]);

    await second.save();
    await tick();
    expect(send).toHaveBeenCalledTimes(1);
    // Everything is stored: the first tab may edit again.
    expect(first.getSnapshot().moved).toBe(false);
    expect(first.apply(AUDIO)).toBe(true);
  });

  it('a tab that was already open shows the dialog instead of starting a second draft', async () => {
    const { page } = await world();
    const first = await page('a');
    const second = await page('b');
    await write(first, EDIT);
    await waitFor(() => expect(second.getSnapshot().found).not.toBeNull());
    expect(second.apply(AUDIO)).toBe(false);
  });

  it('Continue waits while the first tab is sending, and does not send it again', async () => {
    const { page, send, cells } = await world();
    let answer: (result: SaveDraftResult) => void = () => undefined;
    send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const first = await page('a');
    await write(first, EDIT);
    const saving = first.save();
    await tick();
    const second = await page('b');
    const taking = second.continueFound();
    await tick();
    // Still the dialog: the first tab has not had its answer.
    expect(second.getSnapshot().found).not.toBeNull();

    answer(saved(send.mock.calls[0][0]));
    await saving;
    await taking;
    await tick();
    expect(second.getSnapshot().found).toBeNull();
    expect(Object.keys(second.getSnapshot().draft.edits.cells)).toEqual([]);
    expect(await second.save()).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    expect(await cells()).toEqual([]);
  });

  it('a tab that missed the notice cannot write a second draft over the first', async () => {
    const { page, cells } = await world();
    const first = await page('a');
    const second = await page('b', true);
    await write(first, EDIT);
    expect(second.getSnapshot().found).toBeNull();
    await write(second, AUDIO);
    expect(await cells()).toEqual([`${ACT.mc1}|DURATION`]);
    expect(second.getSnapshot().found).not.toBeNull();
    expect(Object.keys(second.getSnapshot().draft.edits.cells)).toEqual([]);
  });

  it('a holder that missed the notice stops at its next change, and sends nothing', async () => {
    const { page, send, cells } = await world();
    const first = await page('a', true);
    await write(first, EDIT);
    const second = await page('b');
    await second.continueFound();
    await second.written();
    await write(first, AUDIO);
    expect(first.getSnapshot().moved).toBe(true);
    expect(await first.save()).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(await cells()).toEqual([`${ACT.mc1}|DURATION`]);
  });

  it('a holder that missed the notice and presses Save at once sends nothing', async () => {
    const { page, send } = await world();
    const first = await page('a', true);
    await write(first, EDIT);
    const second = await page('b');
    await second.continueFound();
    await second.written();
    expect(first.getSnapshot().moved).toBe(false);
    expect(await first.save()).toBeNull();
    expect(first.getSnapshot()).toMatchObject({ moved: true, saving: false });
    expect(send).not.toHaveBeenCalled();
  });

  it('a new row after another tab took over never reuses the id of one already saved here', async () => {
    const { page, send } = await world();
    send.mockImplementation(async (input) => ({
      ...saved(input),
      items: input.newRows.map((row) => ({ target: { kind: 'row' as const, clientId: row.clientId }, state: 'stored' as const })),
      newIds: Object.fromEntries(input.newRows.map((row) => [row.clientId, 500])),
    }));
    const add: DraftOp = { kind: 'add', after: ACT.mc1, values: { ACTIVITYTITLE: 'Welcome' } };
    const first = await page('a');
    await write(first, add);
    await first.save();
    await first.written();
    await write(first, EDIT);
    const second = await page('b');
    await second.discardFound();
    await second.written();
    await tick();
    expect(first.getSnapshot().moved).toBe(false);
    await write(first, add);
    expect(Object.keys(first.getSnapshot().draft.edits.added)).toEqual(['-2']);
  });

  it('a draft taken by the second tab keeps the time it was changed', async () => {
    const { page, device } = await world();
    const first = await page('a');
    // Open already: it hears of the draft, and has not read its time at load.
    const second = await page('b');
    await write(first, EDIT);
    const changed = (await device.load(MARA, plan.channelId))!.updatedAt;
    await waitFor(() => expect(second.getSnapshot().found).not.toBeNull());
    await tick();
    await second.continueFound();
    await second.written();
    expect((await device.load(MARA, plan.channelId))!.updatedAt).toBe(changed);
  });

  it('Discard in the second tab removes the draft from both', async () => {
    const { page, cells } = await world();
    const first = await page('a');
    await write(first, EDIT);
    const second = await page('b');
    await second.discardFound();
    await second.written();
    await tick();
    expect(await cells()).toEqual([]);
    expect(first.getSnapshot().moved).toBe(false);
    expect(Object.keys(first.getSnapshot().draft.edits.cells)).toEqual([]);
    expect(first.apply(AUDIO)).toBe(true);
  });
});
