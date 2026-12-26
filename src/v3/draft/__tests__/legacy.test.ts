/**
 * @jest-environment jsdom
 */
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { durationToStored } from '@/lib/v3/plan/duration';
import { createDraft as createOfflineDraft, recordField, recordMove } from '@/v3/offline/draft';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { createMemoryArea, OfflineStore, toCachedServicePlan } from '@/v3/offline/store';
import type { ConflictCard, OfflineDraft } from '@/v3/offline/types';
import { loadUnsaved, saveUnsaved, unsavedKey } from '@/v3/sync/unsavedStore';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { openDraftDevice } from '../device/store';
import { applyDraft, createDraft, draftConflicts, draftCount, toSaveInput } from '../model';
import { createDraftController } from '../useRunsheetDraft';

// Loaded when called: with the change's source taken away, a test then fails as a test, not as a file that cannot load.
const legacyChanges = (...args: Parameters<typeof import('../legacy').legacyChanges>) => jest.requireActual<typeof import('../legacy')>('../legacy').legacyChanges(...args);

const MARA = { personId: 4021, campus: 'MNL' };
const plan = fixturePlan({ canEdit: true });
const KEY = unsavedKey(MARA.personId, plan.channelId);
const ids = plan.activities.map((a) => a.id);

beforeEach(() => window.localStorage.clear());

const offlineDraft = () => createOfflineDraft(MARA, plan.channelId, toCachedServicePlan(plan));
const title = (draft: OfflineDraft, value: string) => recordField(draft, { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value, loaded: 'Sermon' });

async function world({ offline, texts = [], shown = plan }: { offline?: OfflineDraft; texts?: Parameters<typeof saveUnsaved>[2]; shown?: typeof plan }) {
  const store = new OfflineStore(createMemoryArea());
  await store.ensureIdentity(MARA.personId);
  if (offline) await store.saveDraft(offline);
  saveUnsaved(window.localStorage, KEY, texts);
  const factory = createFakeIndexedDb();
  const device = await openDraftDevice(factory);
  const send = jest.fn(async (_input: SaveDraftInput): Promise<SaveDraftResult> => ({ status: 'failed', reason: 'rock-error', error: 'no' }));
  const open = async () => {
    const controller = createDraftController({
      plan: shown,
      identity: MARA,
      view: 'cards',
      send,
      device: async () => device,
      legacy: legacyChanges(
        async () => store,
        () => window.localStorage,
      ),
    });
    await controller.load();
    return controller;
  };
  const old = async () => ({ offline: await store.loadDraft(MARA, plan.channelId), texts: loadUnsaved(window.localStorage, KEY) });
  return { store, factory, device, send, open, old };
}

/** MC1 is 3 minutes in the plan. */
const MC1_STORED = durationToStored(3);
const UNSAVED = { itemId: ACT.mc1, field: 'DURATION', value: '4', base: MC1_STORED };

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const timedOffline = (at: string): OfflineDraft => ({ ...title(offlineDraft(), 'Sermon part 3'), updatedAt: at });
/** Long enough for a new time to differ from the one before. */
const later = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('the time the found dialog is to tell', () => {
  it.each([
    ['texts alone', {}],
    ['texts with offline changes that have a time', { offline: timedOffline(daysAgo(2)) }],
  ])('is when they were found, typed earlier, for %s', async (_name, old) => {
    const start = new Date().toISOString();
    const w = await world({ ...old, texts: [UNSAVED] });
    const found = (await w.open()).getSnapshot().found!;
    expect(found.told).toEqual({ at: found.updatedAt, unknown: true });
    expect(found.told!.at >= start).toBe(true);
  });

  it('is their own for offline changes alone, also past the age of a draft', async () => {
    const recent = daysAgo(2);
    const near = (await (await world({ offline: timedOffline(recent) })).open()).getSnapshot().found!;
    expect(near).toMatchObject({ updatedAt: recent });
    expect(near.told).toBeUndefined();

    const month = daysAgo(30);
    const far = (await (await world({ offline: timedOffline(month) })).open()).getSnapshot().found!;
    expect(far.told).toEqual({ at: month });
    // Its fourteen days start now.
    expect(far.updatedAt > daysAgo(1)).toBe(true);
  });

  it('stays as it was over a reload and a Continue, until the person changes the draft', async () => {
    const w = await world({ texts: [UNSAVED] });
    const first = await w.open();
    const { told } = first.getSnapshot().found!;
    await later();
    first.continueFound();
    await first.written();

    const second = await w.open();
    expect(second.getSnapshot().found!.told).toEqual(told);
    second.continueFound();
    await later();
    expect(second.apply({ kind: 'set', id: ACT.sermon, field: 'DURATION', value: '40' })).toBe(true);
    await second.written();

    const third = (await w.open()).getSnapshot().found!;
    expect(third.told).toBeUndefined();
    expect(third.updatedAt > told!.at).toBe(true);
  });
});

describe('changes the older version kept on the device', () => {
  it('are offered once, as one draft, and the old copies go', async () => {
    const moved = recordMove(title(offlineDraft(), 'Sermon part 3'), ACT.mc2, 'down', ids);
    const w = await world({ offline: moved, texts: [UNSAVED] });
    const first = await w.open();
    const found = first.getSnapshot().found!;
    expect(draftCount(found.draft)).toBe(3);
    expect(found.view).toBe('table');
    expect(await w.old()).toEqual({ offline: null, texts: [] });

    // The next visit: the same three, not six.
    const next = await w.open();
    expect(draftCount(next.getSnapshot().found!.draft)).toBe(3);
    next.continueFound();
    const input = toSaveInput(plan, next.getSnapshot().draft)!;
    expect(input.fields.map((f) => [f.itemId, f.field, f.baseValue, f.value])).toEqual([
      [ACT.sermon, 'ACTIVITYTITLE', 'Sermon', 'Sermon part 3'],
      [ACT.mc1, 'DURATION', MC1_STORED, '4'],
    ]);
    expect(input.moves).toEqual([{ itemId: ACT.mc2, afterItemId: ids[ids.indexOf(ACT.mc2) + 1] }]);
    expect(w.send).not.toHaveBeenCalled();
  });

  it('are not sent again where Rock already holds them', async () => {
    const mc1 = plan.activities.find((a) => a.id === ACT.mc1)!;
    const failed: OfflineDraft = { ...title(offlineDraft(), 'Sermon'), status: 'failed', fields: [{ opId: 'o1', key: 'k', itemId: ACT.sermon, field: 'ACTIVITYTITLE', base: 'Old', value: 'Sermon' }] };
    const w = await world({ offline: failed, texts: [{ itemId: ACT.mc1, field: 'DURATION', value: String(mc1.durationMinutes), base: '3' }] });
    const controller = await w.open();
    expect(controller.getSnapshot().found).toBeNull();
    expect(await w.old()).toEqual({ offline: null, texts: [] });
  });

  it('stay where they are while the device does not take the draft', async () => {
    const w = await world({ offline: title(offlineDraft(), 'Sermon part 3'), texts: [UNSAVED] });
    w.factory.failWrites = true;
    const controller = await w.open();
    expect(draftCount(controller.getSnapshot().found!.draft)).toBe(2);
    expect((await w.old()).offline?.fields).toHaveLength(1);
    expect((await w.old()).texts).toHaveLength(1);
  });

  it('that waited for a decision wait for it in Review, never over theirs', async () => {
    const gone = 999;
    const card = (id: string, more: object) => ({ id, title: 'x', ...more }) as unknown as ConflictCard;
    const cards = [
      card('f', { kind: 'field', itemId: ACT.mc1, field: 'DURATION', mine: '4', theirs: MC1_STORED }),
      card('kept', { kind: 'field', itemId: ACT.sermon, field: 'DURATION', mine: '40', theirs: durationToStored(45) }),
      card('d', {
        kind: 'deleted',
        itemId: gone,
        changes: [{ field: 'AUDIO', label: 'Audio', value: 'Lapel 2' }],
        restore: { title: 'Baby dedication', durationMinutes: 4, songItemId: null, attributeValues: {}, position: 1, afterIds: [ids[0]] },
      }),
      card('m', { kind: 'moved', itemId: ACT.mc2, afterIds: [ids[0]] }),
    ];
    const review: OfflineDraft = { ...offlineDraft(), status: 'review', review: { synced: 0, others: 1, othersBy: [], cards, decisions: { kept: 'theirs' }, applied: [] } };
    const w = await world({ offline: review });
    const controller = await w.open();
    const { draft } = controller.getSnapshot().found!;
    expect(draftConflicts(plan, draft).map((c) => [c.kind, c.itemId]).sort()).toEqual(
      [
        ['deleted', gone],
        ['moved', ACT.mc2],
        ['value', ACT.mc1],
      ].sort(),
    );
    controller.continueFound();
    expect(await controller.save()).toBeNull();
    expect(w.send).not.toHaveBeenCalled();
  });

  it('keep restricted preacher notes out of the draft and off the device', async () => {
    const w = await world({ texts: [{ itemId: ACT.mc1, field: 'PREACHERNOTES', value: 'private', base: null }, UNSAVED] });
    const controller = await w.open();
    expect(JSON.stringify(controller.getSnapshot().found!.draft)).not.toContain('private');
    expect(JSON.stringify(await w.device.load(MARA, plan.channelId))).not.toContain('private');
  });

  it('older than a draft lives are still offered, and again on the next visit', async () => {
    const month = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const w = await world({ offline: { ...title(offlineDraft(), 'Sermon part 3'), updatedAt: month } });
    await w.open();
    const next = await w.open();
    expect(draftCount(next.getSnapshot().found!.draft)).toBe(1);
  });

  it('join a draft already on the device without writing over what it holds', async () => {
    const w = await world({ texts: [{ ...UNSAVED }, { itemId: ACT.sermon, field: 'DURATION', value: '40', base: durationToStored(45) }] });
    const kept = applyDraft(plan, createDraft(plan), { kind: 'set', id: ACT.mc1, field: 'DURATION', value: '6' });
    await w.device.save(MARA, kept, 'cards');
    const controller = await w.open();
    const found = controller.getSnapshot().found!;
    expect(found.view).toBe('cards');
    expect(Object.values(found.draft.edits.cells).map((c) => [c.itemId, c.value])).toEqual([
      [ACT.mc1, '6'],
      [ACT.sermon, '40'],
    ]);
  });

  it('ask about both of two rows moved two ways', async () => {
    const card = (itemId: number) => ({ id: `m${itemId}`, title: 'x', kind: 'moved', itemId, afterIds: [ids[0]] }) as unknown as ConflictCard;
    const review: OfflineDraft = { ...offlineDraft(), status: 'review', review: { synced: 0, others: 1, othersBy: [], cards: [card(ACT.mc2), card(ACT.sermon)], decisions: {}, applied: [] } };
    const controller = await (await world({ offline: review })).open();
    const conflicts = draftConflicts(plan, controller.getSnapshot().found!.draft);
    expect(conflicts.map((c) => [c.kind, c.itemId])).toEqual(
      expect.arrayContaining([
        ['moved', ACT.mc2],
        ['moved', ACT.sermon],
      ]),
    );
  });

  it('do not bring back an activity that already came back, and keep what had not reached it', async () => {
    const card = (id: string, itemId: number, name: string) =>
      ({
        id,
        title: name,
        kind: 'deleted',
        itemId,
        changes: [{ field: 'DURATION', label: 'Duration', value: '9' }],
        restore: { title: name, durationMinutes: 5, songItemId: null, attributeValues: {}, position: 1, afterIds: [ids[0]] },
      }) as unknown as ConflictCard;
    // MC2 is in the plan and not in the older copy: it is the row the restore made.
    const offline = offlineDraft();
    const review: OfflineDraft = {
      ...offline,
      base: { ...offline.base, activities: offline.base.activities.filter((a) => a.id !== ACT.mc2) },
      status: 'review',
      review: { synced: 0, others: 1, othersBy: [], cards: [card('sent', 998, 'MC2'), card('done', 999, 'Baby dedication')], decisions: {}, applied: ['done'], restoring: ['sent'] },
    };
    const controller = await (await world({ offline: review })).open();
    const { edits } = controller.getSnapshot().found!.draft;
    expect(Object.values(edits.cells).map((c) => [c.itemId, c.field, c.value])).toEqual([[ACT.mc2, 'DURATION', '9']]);
    expect(Object.keys(edits.added)).toEqual([]);
  });

  it('keep the whole of a row someone has deleted since, so that it can be brought back', async () => {
    const without = { ...plan, activities: plan.activities.filter((a) => a.id !== ACT.sermon) };
    const w = await world({ offline: title(offlineDraft(), 'Sermon part 3'), shown: without });
    const { draft } = (await w.open()).getSnapshot().found!;
    expect(draftConflicts(without, draft)).toEqual([expect.objectContaining({ kind: 'deleted', itemId: ACT.sermon })]);
    expect(draft.seen[ACT.sermon]).toMatchObject({ ACTIVITYTITLE: 'Sermon', DURATION: durationToStored(45) });
  });
});
