/** A service's song key in the draft, its Undo after a copy, and an offline restore (runsheet 251). */
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { toServicePlanExport } from '@/lib/v3/plan/exportPayload';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { restoreOps, restoreSnapshot } from '@/v3/offline/reconcile';
import type { DeletedConflictCard } from '@/v3/offline/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createCopyState, undoAtOnce, walkInDraft, type CopyReceipt, type CopyTable, type CopyUndoClient } from '../copyUndo';
import { applyDraft, createDraft, draftPlan, resolveConflict, takeAnswer, toSaveInput, undoDraft, type DraftOp, type RunsheetDraft } from '../model';

const base = fixturePlan({ canEdit: true, entitled: true });
const ID = ACT.preRoll;

/** The fixture with a song and a stored key on one activity. */
const withKey = (song: number | null, keys: string): ServicePlan => ({
  ...base,
  songKeysEnabled: true,
  activities: base.activities.map((activity) =>
    activity.id === ID
      ? { ...activity, songItemId: song, songKeys: keys || undefined, fields: { ...activity.fields, SONGITEMID: song ? String(song) : '', SONGKEYS: keys } }
      : activity,
  ),
});
const plan = withKey(555, 'Bb-B');

const make = (ops: DraftOp[], draft: RunsheetDraft = createDraft(plan, 'keys')) => ops.reduce((next, op) => applyDraft(plan, next, op), draft);
const set = (field: string, value: string): DraftOp => ({ kind: 'set', id: ID, field, value });
const row = (draft: RunsheetDraft, on: ServicePlan = plan) => draftPlan(on, draft).activities.find((a) => a.id === ID)!;
const sent = (draft: RunsheetDraft) => toSaveInput(plan, draft)!.fields.map(({ field, baseValue, value }) => [field, baseValue, value]);
const keys = (activity: PlanActivity) => [activity.fields.SONGITEMID, activity.fields.SONGKEYS, activity.songKeys];

describe('the draft', () => {
  it('shows the key gone with a changed or removed song, and one Undo brings both back', () => {
    for (const song of ['556', '']) {
      const draft = make([set('SONGITEMID', song)]);
      expect(keys(row(draft))).toEqual([song, '', undefined]);
      expect(sent(draft)).toEqual([['SONGITEMID', '555', song]]);
      expect(keys(row(undoDraft(plan, draft)))).toEqual(['555', 'Bb-B', 'Bb-B']);
    }
  });

  it.each(['E', 'Bb-B'])('keeps the key %j named after the new song, also the one the row had', (key) => {
    const draft = make([set('SONGITEMID', '556'), set('SONGKEYS', key)]);
    expect(keys(row(draft))).toEqual(['556', key, key]);
    expect(sent(draft)).toEqual([['SONGITEMID', '555', '556'], ['SONGKEYS', 'Bb-B', key]]);
  });

  it('drops a key set for the song before, and keeps it in Undo', () => {
    const draft = make([set('SONGKEYS', 'E'), set('SONGITEMID', '556')]);
    expect(sent(draft)).toEqual([['SONGITEMID', '555', '556']]);
    expect(keys(row(undoDraft(plan, draft)))).toEqual(['555', 'E', 'E']);
  });

  it('sends a key and title change as one Save', () => {
    const draft = make([set('ACTIVITYTITLE', 'Worship set'), set('SONGKEYS', 'E')]);
    expect(sent(draft).map(([field]) => field)).toEqual(['ACTIVITYTITLE', 'SONGKEYS']);
    expect(row(draft).songKeys).toBe('E');
  });

  it('keeps a new row\'s key only with its song', () => {
    const added = make([{ kind: 'add', after: ID, values: { ACTIVITYTITLE: 'Song', SONGITEMID: '555', SONGKEYS: 'E' } }]);
    expect(toSaveInput(plan, added)!.newRows[0]).toMatchObject({ songItemId: 555, attributeValues: { SONGKEYS: 'E' } });
    const id = Number(Object.keys(added.edits.added)[0]);
    const changed = applyDraft(plan, added, { kind: 'set', id, field: 'SONGITEMID', value: '556' });
    expect(toSaveInput(plan, changed)!.newRows[0].attributeValues).not.toHaveProperty('SONGKEYS');
  });

  const answer = (input: SaveDraftInput, stored: boolean[]): SaveDraftResult => ({
    status: stored.every(Boolean) ? 'saved' : 'partial',
    items: input.fields.map(({ itemId, field }, i) => ({ target: { kind: 'field', itemId, field }, state: stored[i] ? 'stored' : 'not-stored' })),
    conflicts: [],
    newIds: {},
    changes: [],
    history: { recorded: true },
  });

  it('takes a stored song change with the key cleared, and keeps a key not yet stored over the empty one', () => {
    const alone = make([set('SONGITEMID', '556')]);
    expect(keys(takeAnswer(plan, alone, answer(toSaveInput(plan, alone)!, [true])).plan.activities.find((a) => a.id === ID)!)).toEqual(['556', '', undefined]);
    const both = make([set('SONGITEMID', '556'), set('SONGKEYS', 'Bb-B')]);
    const taken = takeAnswer(plan, both, answer(toSaveInput(plan, both)!, [true, false]));
    expect(toSaveInput(taken.plan, taken.draft)!.fields).toEqual([expect.objectContaining({ field: 'SONGKEYS', baseValue: '', value: 'Bb-B' })]);
  });

  it('drops the key with a song change given up in Review', () => {
    const draft = make([set('SONGITEMID', '556'), set('SONGKEYS', 'E')]);
    const theirs = resolveConflict(plan, draft, { kind: 'value', target: { kind: 'field', itemId: ID, field: 'SONGITEMID' }, itemId: ID, field: 'SONGITEMID', yours: '556', theirs: '557', by: null }, 'theirs');
    expect(toSaveInput(plan, theirs)).toBeNull();
  });

  it('keeps the key in a share or PDF', () => {
    expect(toServicePlanExport(plan).activities.find((a) => a.id === ID)).toMatchObject({ songKeys: 'Bb-B' });
  });
});

describe('Undo of a copy that brought a song and its key', () => {
  const after = withKey(556, 'E');
  const receipt: CopyReceipt = {
    addedItemIds: [],
    updatedRows: [{ itemId: ID, fields: [{ key: 'SONGKEYS', before: 'Bb-B', now: 'E' }, { key: 'SONGITEMID', before: '555', now: '556' }] }],
    planned: [],
  };

  it('at once writes the song first, then the key over the empty one it leaves', async () => {
    const writes: string[][] = [];
    const client = {
      read: async () => after,
      save: async ({ field, value, baseValue }: { field: string; value: string; baseValue: string }) => {
        writes.push([field, baseValue, value]);
        return { status: 'saved' };
      },
    } as unknown as CopyUndoClient;
    expect(await undoAtOnce(createCopyState(receipt, client), client, (id) => id)).toMatchObject({ result: true, left: [] });
    expect(writes).toEqual([['SONGITEMID', '556', '555'], ['SONGKEYS', '', 'Bb-B']]);
  });

  it.each(['Bb-B', 'E'])('in the Table puts the key %j back beside the song', async (before) => {
    const state = createCopyState({ ...receipt, updatedRows: [{ itemId: ID, fields: [{ key: 'SONGKEYS', before, now: 'E' }, { key: 'SONGITEMID', before: '555', now: '556' }] }] }, { read: async () => after } as unknown as CopyUndoClient);
    let draft = createDraft(after, 'undo');
    const table: CopyTable = {
      open: () => true,
      rows: () => draftPlan(after, draft).activities,
      deleted: () => false,
      resolve: (id) => id,
      busy: () => false,
      apply: (op, step) => {
        draft = applyDraft(after, draft, op, { step });
        return ID;
      },
    };
    expect(await walkInDraft(state, 'undo', table, after, { read: async () => after } as unknown as CopyUndoClient, () => {})).toMatchObject({ left: [] });
    expect(toSaveInput(after, draft)!.fields.map((f) => [f.field, f.value])).toEqual([['SONGITEMID', '555'], ['SONGKEYS', before]]);
  });
});

it('Undo of a copy leaves the key when someone else changed its song', async () => {
  const theirs = withKey(557, '');
  const save = jest.fn();
  const client = { read: async () => theirs, save } as unknown as CopyUndoClient;
  const receipt: CopyReceipt = {
    addedItemIds: [],
    updatedRows: [{ itemId: ID, fields: [{ key: 'SONGKEYS', before: 'Bb-B', now: '' }, { key: 'SONGITEMID', before: '555', now: '556' }] }],
    planned: [],
  };
  const result = await undoAtOnce(createCopyState(receipt, client), client, (id) => id);
  expect(save).not.toHaveBeenCalled();
  expect(result.left).toHaveLength(2);
});

describe('an offline restore', () => {
  const card = (changes: DeletedConflictCard['changes']): DeletedConflictCard => ({
    id: 'd-1',
    kind: 'deleted',
    itemId: 9,
    title: 'Worship',
    changes,
    durationMinutes: 5,
    restore: { title: 'Worship', durationMinutes: 5, songItemId: 555, attributeValues: { SONGKEYS: 'Bb-B' }, position: 0, afterIds: [] },
  });
  const fields = (changes: DeletedConflictCard['changes']) =>
    restoreOps('d-1', restoreSnapshot(card(changes), { activities: [] }), (_field, value) => value).flatMap((op) =>
      op.kind === 'saveField' ? [[op.field, op.value]] : [],
    );

  it('writes the key after its song, which would clear it', () => {
    expect(fields([])).toEqual([['SONGITEMID', '555'], ['SONGKEYS', 'Bb-B']]);
  });

  it('leaves the old key behind when the song was changed offline', () => {
    expect(fields([{ field: 'SONGITEMID', label: 'Song', value: '556' }])).toEqual([['SONGITEMID', '556']]);
  });
});
