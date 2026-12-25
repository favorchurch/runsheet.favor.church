import type { ApplyFit, ApplyToTargetInput, ReadApplyTargetInput } from '@/lib/v3/apply/types';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import type { OfflineServer } from '@/v3/offline/OfflineWorkspace';
import type { WorkspaceActions } from '@/v3/workspace/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ApplyClient } from '../client';
import { createApplyController, sheetPlan, type ApplyController } from '../controller';
import { snapshotOf } from '../fixtures/data';

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const T11 = { channelId: 11, name: 'S // 11AM', time: '11AM' };
const T4 = { channelId: 4, name: 'S // 4PM', time: '4PM' };

const ready = (input: ReadApplyTargetInput, over: Record<string, Partial<ApplyFit>> = {}): ApplyFit[] =>
  input.changes.map((change) => ({
    id: change.id,
    fit: 'ready',
    targetItemId: change.itemId,
    seen: change.kind === 'field' ? change.before : change.title,
    ...over[`${input.targetChannelId}/${change.id}`],
  }) as ApplyFit);

function setup(over: Partial<ApplyClient> = {}) {
  const sent: ApplyToTargetInput[] = [];
  const client = {
    list: jest.fn(async () => ({ success: true as const, targets: [T11, T4] })),
    read: jest.fn(async (input: ReadApplyTargetInput) => ({ success: true as const, fits: ready(input) })),
    apply: jest.fn(async (input: ApplyToTargetInput) => {
      sent.push(input);
      return { success: true as const, outcomes: input.selected.map(({ id }) => ({ id, status: 'saved' as const })) };
    }),
    phase: jest.fn(async () => null),
    ...over,
  };
  const apply = createApplyController({ channelId: 9, client });
  apply.setSource(fixturePlan({ canEdit: true }));
  return { apply, client, sent };
}

const saved = async (request: Parameters<FieldSaveTransport>[0]): Promise<SaveFieldResult> => ({ status: 'saved', itemId: request.itemId, field: request.field, value: request.value, history: HISTORY });
const save = (apply: ApplyController, itemId: number, from: string, to: string, field = 'LIGHTING') =>
  apply.wrapSave(saved)({ itemId, field, baseValue: from, value: to });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const keys = (apply: ApplyController) => apply.getSnapshot().rows.map((row) => row.key);

async function opened(apply: ApplyController) {
  await settle();
  apply.open();
  await settle();
  return apply.getSnapshot().sheet!;
}

function actions(over: Partial<WorkspaceActions> = {}): WorkspaceActions {
  return {
    addActivity: async () => ({ status: 'saved', itemId: 100, history: HISTORY }),
    duplicateActivity: async () => ({ status: 'saved', itemId: 101, history: HISTORY }),
    moveActivity: async ({ itemId }) => ({ status: 'saved', itemId, history: HISTORY }),
    deleteActivity: async ({ itemId }) => ({ status: 'saved', itemId, history: HISTORY, restore: snapshotOf('Sermon') }),
    restoreActivity: async () => ({ status: 'saved', itemId: 102, history: HISTORY }),
    refresh: () => undefined,
    ...over,
  };
}

describe('what gets listed', () => {
  it.each<[string, SaveFieldResult]>([
    ['failed', { status: 'failed', reason: 'rock-error', error: 'no' }],
    ['in conflict', { status: 'conflict', itemId: 6, field: 'LIGHTING', theirs: 'x', by: null }],
  ])('lists nothing for a save that %s, and asks the server nothing', async (_name, result) => {
    const { apply, client } = setup();
    await apply.wrapSave(async () => result)({ itemId: 6, field: 'LIGHTING', baseValue: 'a', value: 'b' });
    await settle();
    expect(keys(apply)).toEqual([]);
    expect(client.list).not.toHaveBeenCalled();
  });

  it('lists nothing while a save is still on its way', async () => {
    const { apply, client } = setup();
    void apply.wrapSave(() => new Promise<SaveFieldResult>(() => undefined))({ itemId: 6, field: 'LIGHTING', baseValue: 'a', value: 'b' });
    await settle();
    expect(keys(apply)).toEqual([]);
    expect(client.list).not.toHaveBeenCalled();
  });

  it('lists the other services once per visit, on the first confirmed change', async () => {
    const { apply, client } = setup();
    expect(client.list).not.toHaveBeenCalled();
    await save(apply, 6, 'a', 'b');
    await settle();
    await save(apply, 6, 'b', 'c');
    apply.dismiss();
    await save(apply, 7, 'a', 'b');
    await settle();
    expect(client.list).toHaveBeenCalledTimes(1);
    expect(client.list).toHaveBeenCalledWith(9);
  });

  it.each<[string, ApplyClient['list']]>([
    ['refuses', async () => ({ success: false, error: 'no' })],
    ['cannot be reached', async () => Promise.reject(new Error('offline'))],
  ])('asks again on the next confirmed save when the listing %s', async (_name, failing) => {
    const list = jest.fn(failing);
    const { apply } = setup({ list });
    await save(apply, 6, 'a', 'b');
    await settle();
    expect(apply.getSnapshot().targets).toEqual([]);
    list.mockResolvedValueOnce({ success: true, targets: [T11] });
    await save(apply, 6, 'b', 'c');
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
    expect(apply.getSnapshot().targets).toEqual([T11]);
  });

  it('lists deletes, counts adds and duplicates, and never lists a move', async () => {
    const { apply } = setup();
    const wrapped = apply.wrapActions(actions());
    await wrapped.moveActivity({ itemId: 6, direction: 'up' });
    expect(keys(apply)).toEqual([]);
    await wrapped.deleteActivity({ itemId: 11 });
    await wrapped.addActivity({ afterItemId: null, title: 'New' });
    await wrapped.duplicateActivity({ itemId: 6 });
    await save(apply, 100, 'a', 'b');
    await save(apply, 101, 'a', 'b');
    expect([keys(apply), apply.getSnapshot().added]).toEqual([['11:'], 2]);
  });

  it('takes an undone delete off the list', async () => {
    const { apply } = setup();
    const wrapped = apply.wrapActions(actions());
    const deleted = await wrapped.deleteActivity({ itemId: 11 });
    if (deleted.status !== 'saved') throw new Error('not deleted');
    await wrapped.restoreActivity({ snapshot: deleted.restore, requestKey: 'k' });
    expect(keys(apply)).toEqual([]);
  });

  it.each<[string, WorkspaceActions['restoreActivity']]>([
    ['fails in Rock', async () => ({ status: 'failed', reason: 'rock-error', error: 'no' })],
    ['gets no answer', async () => Promise.reject(new Error('offline'))],
  ])('stops offering a delete whose restore %s', async (_name, restoreActivity) => {
    const { apply } = setup();
    const wrapped = apply.wrapActions(actions({ restoreActivity }));
    const deleted = await wrapped.deleteActivity({ itemId: 11 });
    if (deleted.status !== 'saved') throw new Error('not deleted');
    await wrapped.restoreActivity({ snapshot: deleted.restore, requestKey: 'k' }).catch(() => undefined);
    expect(keys(apply)).toEqual([]);
  });

  it('lists what the reconnect batch confirms, and nothing it refuses', async () => {
    const { apply } = setup();
    const server = apply.wrapServer({
      saveField: saved,
      actions: actions(),
      applyBatch: async () => ({
        success: true,
        results: [
          { opId: 'ok', result: { status: 'saved', itemId: 6, field: 'LIGHTING', value: 'b', history: HISTORY } },
          { opId: 'no', result: { status: 'failed', reason: 'rock-error', error: 'no' } },
          { opId: 'new', result: { status: 'saved', itemId: 100, history: HISTORY } },
          { opId: 'onNew', result: { status: 'saved', itemId: 100, field: 'LIGHTING', value: 'b', history: HISTORY } },
        ],
      }),
    } as unknown as OfflineServer);
    await server.applyBatch([
      { kind: 'saveField', opId: 'ok', itemId: 6, field: 'LIGHTING', baseValue: 'a', value: 'b' },
      { kind: 'saveField', opId: 'no', itemId: 7, field: 'LIGHTING', baseValue: 'a', value: 'b' },
      { kind: 'add', opId: 'new', afterItemId: null, title: 'New' },
      { kind: 'saveField', opId: 'onNew', itemId: 'new', field: 'LIGHTING', baseValue: '', value: 'b' },
    ] as Parameters<OfflineServer['applyBatch']>[0]);
    expect([keys(apply), apply.getSnapshot().added]).toEqual([['6:LIGHTING'], 1]);
  });

  it('wraps the offline server’s own save and actions too', async () => {
    const { apply } = setup();
    const server = apply.wrapServer({ saveField: saved, actions: actions(), applyBatch: jest.fn() } as unknown as OfflineServer);
    await server.saveField({ itemId: 6, field: 'LIGHTING', baseValue: 'a', value: 'b' });
    await server.actions.deleteActivity({ itemId: 11 });
    expect(keys(apply)).toEqual(['6:LIGHTING', '11:']);
  });
});

describe('the sheet', () => {
  it('starts with everything ticked and reads again each time it opens', async () => {
    const { apply, client } = setup();
    await save(apply, 6, 'a', 'b');
    const sheet = await opened(apply);
    expect([sheet.phase, sheet.offRows.size, sheet.offTargets.size]).toEqual(['ready', 0, 0]);
    apply.tickTarget(4, false);
    apply.close();
    expect(keys(apply)).toEqual(['6:LIGHTING']);
    expect((await opened(apply)).offTargets.size).toBe(0);
    expect(client.read).toHaveBeenCalledTimes(4);
  });

  it('counts only ticked, possible changes, and services that get at least one', async () => {
    const { apply } = setup({
      read: async (input) => ({
        success: true,
        fits: ready(input, { '4/6:LIGHTING': { fit: 'missing' }, '4/7:LIGHTING': { fit: 'same' }, '11/8:LIGHTING': { fit: 'same' }, '4/8:LIGHTING': { fit: 'same' } }),
      }),
    });
    for (const item of [6, 7, 8]) await save(apply, item, 'a', 'b');
    const plan = sheetPlan(await opened(apply));
    expect(plan.rows.map((row) => row.key)).toEqual(['6:LIGHTING', '7:LIGHTING']);
    expect(plan.reached.map((target) => target.time)).toEqual(['11AM']);
  });

  it('sends each service only what it takes, and clears the list when all of it lands', async () => {
    const { apply, sent } = setup({
      read: async (input) => ({ success: true, fits: ready(input, { '4/7:LIGHTING': { fit: 'missing' } }) }),
    });
    await save(apply, 6, 'a', 'b');
    await save(apply, 7, 'a', 'b');
    await opened(apply);
    await apply.apply();
    const calls = sent.map((input) => [input.targetChannelId, input.changes.length, input.selected.map((one) => one.id)]);
    expect(calls).toEqual([
      [11, 2, ['6:LIGHTING', '7:LIGHTING']],
      [4, 2, ['6:LIGHTING']],
    ]);
    expect(apply.getSnapshot()).toMatchObject({ sheet: null, rows: [] });
  });

  it('starts a new list with only the next save after a full apply', async () => {
    const { apply } = setup();
    await save(apply, 6, 'a', 'b');
    await opened(apply);
    await apply.apply();
    expect(apply.getSnapshot()).toMatchObject({ sheet: null, rows: [], toast: 'Applied to 11AM and 4PM.' });
    await save(apply, 7, 'a', 'b');
    expect(keys(apply)).toEqual(['7:LIGHTING']);
  });

  it('keeps only what is left when several changes and services fail, and adds the next save to it', async () => {
    const refused = new Set(['4/6:LIGHTING', '11/7:LIGHTING', '4/7:LIGHTING']);
    const { apply } = setup({
      apply: async (input) => ({
        success: true,
        outcomes: input.selected.map(({ id }) =>
          refused.has(`${input.targetChannelId}/${id}`) ? { id, status: 'left', reason: 'Held.' } : { id, status: 'saved' },
        ),
      }),
    });
    for (const item of [6, 7, 8]) await save(apply, item, 'a', 'b');
    await opened(apply);
    await apply.apply();
    await settle();
    const sheet = apply.getSnapshot().sheet!;
    expect(sheet.rows.map((row) => [row.key, [...row.done]])).toEqual([
      ['6:LIGHTING', [11]],
      ['7:LIGHTING', []],
    ]);
    expect(sheet.left).toMatchObject({ applied: true });
    expect([...sheet.left!.reasons.get('6:LIGHTING')!]).toEqual([[4, 'Held.']]);
    expect(apply.getSnapshot().toast).toBeNull();
    apply.close();
    await save(apply, 9, 'a', 'b');
    expect(keys(apply)).toEqual(['6:LIGHTING', '7:LIGHTING', '9:LIGHTING']);
  });

  it.each<[string, ApplyClient['apply'], string]>([
    ['refuses the whole call', async () => ({ success: false, error: 'Not allowed.' }), 'Not allowed.'],
    ['cannot be reached', async () => Promise.reject(new Error('offline')), 'Could not reach 11AM. Check it before you try again.'],
  ])('leaves every change for a service that %s', async (_name, applyCall, reason) => {
    const { apply } = setup({ apply: applyCall });
    await save(apply, 6, 'a', 'b');
    await opened(apply);
    await apply.apply();
    const sheet = apply.getSnapshot().sheet!;
    expect(sheet.left!.reasons.get('6:LIGHTING')!.get(11)).toBe(reason);
    expect(sheet.left!.applied).toBe(false);
  });

  it('shows a value that moved before Try again replaces it', async () => {
    let current: string | null = null;
    const applyCall = jest.fn(async (input: ApplyToTargetInput) => ({
      success: true as const,
      outcomes: input.selected.map(({ id }) => (current === null ? { id, status: 'left' as const, reason: 'Changed.' } : { id, status: 'saved' as const })),
    }));
    const { apply } = setup({
      apply: applyCall,
      read: async (input) => ({ success: true, fits: ready(input, current ? { '11/6:LIGHTING': { fit: 'replace', current, seen: 'token-2' } as Partial<ApplyFit> } : {}) }),
    });
    await save(apply, 6, 'a', 'b');
    await opened(apply);
    await apply.apply();
    await settle();
    applyCall.mockClear();
    current = 'theirs';
    await apply.apply();
    expect(applyCall).not.toHaveBeenCalled();
    expect(apply.getSnapshot().sheet!.fits.get('6:LIGHTING')!.get(11)).toMatchObject({ fit: 'replace', current: 'theirs' });
    await apply.apply();
    expect(applyCall.mock.calls.map(([input]) => input.selected[0].seen)).toContain('token-2');
    expect(apply.getSnapshot().sheet).toBeNull();
  });

  it('writes each service to the row it read there, handing back what it read and not the shown name', async () => {
    const read = jest.fn(async (input: ReadApplyTargetInput) => ({
      success: true as const,
      fits: input.changes.map(({ id, itemId }): ApplyFit => ({
        id,
        fit: 'replace',
        targetItemId: input.targetChannelId * 1000 + itemId,
        current: 'Sam Speaker',
        seen: `token-${input.targetChannelId}`,
      })),
    }));
    const { apply, sent } = setup({ read });
    await save(apply, 6, 'a', 'b');
    await opened(apply);
    await apply.apply();
    const change = { id: '6:LIGHTING', kind: 'field', itemId: 6, field: 'LIGHTING', before: 'a', after: 'b' };
    const to = (target: number) => ({
      sourceChannelId: 9,
      targetChannelId: target,
      changes: [change],
      selected: [{ id: '6:LIGHTING', targetItemId: target * 1000 + 6, seen: `token-${target}` }],
    });
    expect(sent).toEqual([to(11), to(4)]);
    expect(read.mock.calls.map(([input]) => input.sourceChannelId)).toEqual([9, 9]);
  });

  it('reads again, and writes nothing, when a listed value was saved again while the sheet was open', async () => {
    const { apply, client } = setup();
    await save(apply, 6, 'a', 'b');
    await opened(apply);
    await save(apply, 6, 'b', 'c');
    await apply.apply();
    await settle();
    expect(client.apply).not.toHaveBeenCalled();
    expect(apply.getSnapshot().sheet!.rows[0].after).toBe('c');
  });

  it('closes, writing nothing, when every listed value was put back while it was open', async () => {
    const { apply, client } = setup();
    await save(apply, 6, 'a', 'b');
    await opened(apply);
    await save(apply, 6, 'b', 'a');
    await apply.apply();
    expect(apply.getSnapshot().sheet).toBeNull();
    expect(client.apply).not.toHaveBeenCalled();
  });

  it('cannot be closed while applying', async () => {
    const { apply } = setup({ apply: () => new Promise(() => undefined) });
    await save(apply, 6, 'a', 'b');
    await opened(apply);
    void apply.apply();
    apply.close();
    apply.tickTarget(4, false);
    expect(apply.getSnapshot().sheet).toMatchObject({ phase: 'applying' });
    expect(apply.getSnapshot().sheet!.offTargets.size).toBe(0);
  });

  it('says it could not read, and reads again on Try again', async () => {
    const read = jest.fn(async (input: ReadApplyTargetInput) => ({ success: true as const, fits: ready(input) }));
    read.mockResolvedValueOnce({ success: false, error: 'no' } as never);
    const { apply } = setup({ read });
    await save(apply, 6, 'a', 'b');
    expect((await opened(apply)).phase).toBe('error');
    apply.retry();
    await settle();
    expect(apply.getSnapshot().sheet!.phase).toBe('ready');
  });

  it('drops the answer to a read the sheet was closed on', async () => {
    let answer: (() => void) | undefined;
    const { apply } = setup({
      read: (input) => new Promise((resolve) => (answer = () => resolve({ success: true, fits: ready(input) }))),
    });
    await save(apply, 6, 'a', 'b');
    await settle();
    apply.open();
    await settle();
    apply.close();
    answer!();
    await settle();
    expect(apply.getSnapshot().sheet).toBeNull();
  });
});

it('names a later change by the name a restore gave an activity whose rename is off the list', async () => {
  const { apply } = setup();
  const planned = fixturePlan({ canEdit: true }).activities.find((activity) => activity.id === 6)!.title;
  const history = apply.wrapHistory({
    listChanges: jest.fn(),
    saveField: async (input) => ({ status: 'saved', itemId: input.itemId, field: input.field, value: input.value, history: HISTORY }),
  });
  await save(apply, 6, planned, 'Renamed', 'ACTIVITYTITLE');
  apply.dismiss();
  await history.saveField({ channelId: 9, itemId: 6, field: 'ACTIVITYTITLE', baseValue: 'Renamed', value: planned });
  expect(keys(apply)).toEqual([]);
  await save(apply, 6, 'a', 'b');
  expect(apply.getSnapshot().rows[0].title).toBe(planned);
});

it.each<[string, SaveFieldResult]>([
  ['gets an error from Rock', { status: 'failed', reason: 'rock-error', error: 'no' }],
  ['is refused', { status: 'failed', reason: 'rejected', error: 'no' }],
  ['is in conflict', { status: 'conflict', itemId: 6, field: 'LIGHTING', theirs: 'x', by: null }],
])('leaves a listed field as it was when its restore %s', async (_name, result) => {
  const { apply } = setup();
  const history = apply.wrapHistory({ listChanges: jest.fn(), saveField: async () => result });
  await save(apply, 6, 'a', 'b');
  const listed = apply.getSnapshot().rows;
  await expect(history.saveField({ channelId: 9, itemId: 6, field: 'LIGHTING', baseValue: 'b', value: 'a' })).resolves.toBe(result);
  expect(apply.getSnapshot().rows).toEqual(listed);
});

/** Two changes; the apply leaves A in both services and B in 4PM, and `after` answers each read from then on. */
async function partFailed(after: (input: ReadApplyTargetInput) => ApplyFit[] | null) {
  let tried = false;
  let applies = 0;
  const sent: ApplyToTargetInput[] = [];
  const made = setup({
    read: jest.fn(async (input: ReadApplyTargetInput) => {
      const fits = tried ? after(input) : ready(input);
      return fits ? { success: true as const, fits } : { success: false as const, error: 'no' };
    }),
    apply: jest.fn(async (input: ApplyToTargetInput) => {
      sent.push(input);
      // The first apply is one call to each service.
      const first = ++applies <= 2;
      tried = true;
      const leaves = (id: string) => first && (id === '6:LIGHTING' || input.targetChannelId === T4.channelId);
      return {
        success: true as const,
        outcomes: input.selected.map(({ id }) => (leaves(id) ? { id, status: 'left' as const, reason: 'Held.' } : { id, status: 'saved' as const })),
      };
    }),
  });
  await save(made.apply, 6, 'a', 'b');
  await save(made.apply, 6, 'c', 'd', 'AUDIO');
  await opened(made.apply);
  await made.apply.apply();
  await settle();
  return { ...made, sent };
}

const same = (input: ReadApplyTargetInput, held: (id: string) => boolean) =>
  ready(input, Object.fromEntries(input.changes.filter((change) => held(change.id)).map((change) => [`${input.targetChannelId}/${change.id}`, { fit: 'same' as const }])));

it('drops only the left pairs that read as already applied, and tries the rest again', async () => {
  // 11AM holds A after all, and 4PM holds B: A is still owed to 4PM alone.
  const { apply, sent } = await partFailed((input) => same(input, (id) => (input.targetChannelId === T11.channelId ? id === '6:LIGHTING' : id === '6:AUDIO')));
  const sheet = apply.getSnapshot().sheet!;
  expect(sheet.rows.map((row) => row.key)).toEqual(['6:LIGHTING']);
  expect(sheet.targets).toEqual([T4]);
  expect([...sheet.left!.reasons].map(([key, by]) => [key, [...by.keys()]])).toEqual([['6:LIGHTING', [T4.channelId]]]);
  expect(sheet.left!.applied).toBe(true);
  expect(keys(apply)).toEqual(['6:LIGHTING']);
  expect([...apply.getSnapshot().rows[0].done]).toEqual([T11.channelId]);

  const before = sent.length;
  await apply.apply();
  expect(sent.slice(before).map((input) => [input.targetChannelId, input.selected.map(({ id }) => id)])).toEqual([[T4.channelId, ['6:LIGHTING']]]);
});

it('writes nothing when the read before Try again fails', async () => {
  let readable = true;
  const { apply, sent } = await partFailed((input) => (readable ? ready(input) : null));
  const before = sent.length;
  const left = apply.getSnapshot().sheet!.left;
  readable = false;
  await apply.apply();
  expect(sent).toHaveLength(before);
  expect(apply.getSnapshot().sheet).toMatchObject({ phase: 'error', left });
});

it('writes nothing when the read before Try again finds everything applied', async () => {
  let held = false;
  const { apply, sent } = await partFailed((input) => same(input, () => held));
  const before = sent.length;
  held = true;
  await apply.apply();
  expect(sent).toHaveLength(before);
  expect(apply.getSnapshot()).toMatchObject({ sheet: null, rows: [], toast: 'Applied to 11AM and 4PM.' });
});
