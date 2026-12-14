import type { ApplyOfflineBatchResult, OfflineOp, OfflineOpResult, ServicePlan } from '@/lib/v3/plan/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { MAX_FIELD_VALUE_LENGTH } from '@/lib/v3/plan/fields';
import { VALUE_TOO_LONG, createDraft, offlineFieldError, orderAfterMoves, recordField, recordMove } from '../draft';
import { MAX_OFFLINE_OPS } from '@/server-actions/v3/plan/schemas';
import { applyDecisions, countOthersChanges, movesToPlace, restoreOps, restoreSnapshot, syncDraft, type OfflineTransport } from '../reconcile';
import type { DeletedConflictCard, MovedConflictCard, OfflineDraft } from '../types';

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const PAOLO = { personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:52:00.000Z' };

function withFields(plan: ServicePlan): ServicePlan {
  return {
    ...plan,
    activities: plan.activities.map((a) => ({
      ...a,
      fields: {
        ACTIVITYTITLE: a.title,
        DURATION: String(a.durationMinutes),
        LIGHTING: a.teamNotes.find((n) => n.key === 'LIGHTING')?.value ?? '',
        AUDIO: a.teamNotes.find((n) => n.key === 'AUDIO')?.value ?? '',
      },
    })),
  };
}

const base = withFields(fixturePlan({ canEdit: true }));
const order = base.activities.map((a) => a.id);

type Reply = (op: OfflineOp) => OfflineOpResult['result'];
const saved: Reply = (op) =>
  op.kind === 'saveField'
    ? { status: 'saved', itemId: 1, field: op.field, value: op.value, history: HISTORY }
    : { status: 'saved', itemId: 1, history: HISTORY };

/**
 * A runsheet server for these tests. An add carries an op id, and Rock marks the row it creates with
 * it: the same op sent again finds that row (applyOfflineBatch's replay protection). Pass the same
 * `rock` to two transports to send again to the same Rock.
 */
const newRowSaved: Reply = (op) =>
  op.kind === 'saveField' ? { status: 'saved', itemId: 3001, field: op.field, value: op.value, history: HISTORY } : saved(op);

function transport(reply: Reply = saved, fresh: ServicePlan | null = base, rock: Map<string, number> = new Map(), newRow: Reply = newRowSaved) {
  const batches: OfflineOp[][] = [];
  const restores: OfflineOp[] = [];
  const answer = (op: OfflineOp): OfflineOpResult['result'] => {
    if (op.kind === 'add') {
      restores.push(op);
      if (!rock.has(op.opId)) rock.set(op.opId, 3001 + rock.size);
      return { status: 'saved', itemId: rock.get(op.opId)!, history: HISTORY };
    }
    if (op.kind === 'saveField' && typeof op.itemId === 'string') return newRow(op);
    return reply(op);
  };
  const t: OfflineTransport & { batches: OfflineOp[][]; restores: OfflineOp[]; rock: Map<string, number>; loads: number } = {
    batches,
    restores,
    rock,
    loads: 0,
    applyBatch: jest.fn(async (ops: OfflineOp[]): Promise<ApplyOfflineBatchResult> => {
      batches.push(ops);
      const results = ops.map((op) => ({ opId: op.opId, result: answer(op) }));
      return { success: results.every((r) => r.result.status === 'saved'), results };
    }),
    loadPlan: jest.fn(async () => {
      t.loads += 1;
      return fresh;
    }),
  };
  return t;
}

/** Rock writes the batch, then the answer is lost on the way back. */
function loseAnswerOnce(t: ReturnType<typeof transport>) {
  const real = (t.applyBatch as jest.Mock).getMockImplementation()!;
  (t.applyBatch as jest.Mock).mockImplementationOnce(async (ops: OfflineOp[]) => {
    await real(ops);
    throw new TypeError('Failed to fetch');
  });
}

function draftWith(...edits: Array<[number, string, string, string]>): OfflineDraft {
  return edits.reduce(
    (d, [itemId, field, value, loaded]) => recordField(d, { itemId, field, value, loaded }),
    createDraft(MARA, base.channelId, base),
  );
}

describe('syncDraft', () => {
  /** A long offline session: more moves than one request takes (each one down, then back up). */
  function manyMoves(count: number): OfflineDraft {
    const draft = createDraft(MARA, base.channelId, base);
    const moves = Array.from({ length: count }, (_, i) => ({
      opId: `m${i}`,
      itemId: order[0],
      direction: i % 2 === 0 ? ('down' as const) : ('up' as const),
      baseAfterItemId: i % 2 === 0 ? null : order[1],
    }));
    return { ...draft, moves };
  }

  it('holds back only a value too long for the server, and syncs the rest of the batch', async () => {
    const t = transport();
    // The server's schema refuses the whole batch when one value is too long.
    const real = (t.applyBatch as jest.Mock).getMockImplementation()!;
    (t.applyBatch as jest.Mock).mockImplementation(async (ops: OfflineOp[]) =>
      ops.some((op) => op.kind === 'saveField' && op.value.length > MAX_FIELD_VALUE_LENGTH) ? { success: false, results: [] } : real(ops),
    );
    const long = 'x'.repeat(MAX_FIELD_VALUE_LENGTH + 1);
    let draft = createDraft(MARA, base.channelId, base);
    draft = recordField(draft, { itemId: ACT.sermon, field: 'LIGHTING', value: 'Preach look', loaded: '' });
    draft = recordField(draft, { itemId: ACT.sermon, field: 'AUDIO', value: long, loaded: '' });

    const outcome = await syncDraft(draft, t);

    expect(t.batches.flat().map((op) => (op.kind === 'saveField' ? op.field : op.kind))).toEqual(['LIGHTING']);
    expect(outcome).toMatchObject({ kind: 'synced', synced: 1 });
    expect(outcome.leftovers.map((f) => [f.field, f.value.length])).toEqual([['AUDIO', MAX_FIELD_VALUE_LENGTH + 1]]);
    // It reads as an error on the field, as a live save of the same value does.
    expect(offlineFieldError('AUDIO', long)).toBe(VALUE_TOO_LONG);
    expect(offlineFieldError('AUDIO', 'x'.repeat(MAX_FIELD_VALUE_LENGTH))).toBeNull();
  });

  it('holds back a field whose server value is too long to send as its base, and syncs the rest', async () => {
    const t = transport();
    // The server's schema also refuses the whole batch when a base value is too long.
    const real = (t.applyBatch as jest.Mock).getMockImplementation()!;
    (t.applyBatch as jest.Mock).mockImplementation(async (ops: OfflineOp[]) =>
      ops.some((op) => op.kind === 'saveField' && (op.baseValue?.length ?? 0) > MAX_FIELD_VALUE_LENGTH)
        ? { success: false, results: [] }
        : real(ops),
    );
    const long = 'x'.repeat(MAX_FIELD_VALUE_LENGTH + 1);
    let draft = createDraft(MARA, base.channelId, base);
    draft = recordField(draft, { itemId: ACT.sermon, field: 'LIGHTING', value: 'Preach look', loaded: '' });
    draft = recordField(draft, { itemId: ACT.sermon, field: 'AUDIO', value: 'Short now', loaded: long });

    const outcome = await syncDraft(draft, t);

    expect(t.batches.flat().map((op) => (op.kind === 'saveField' ? op.field : op.kind))).toEqual(['LIGHTING']);
    expect(outcome).toMatchObject({ kind: 'synced', synced: 1 });
    expect(outcome.leftovers.map((f) => [f.field, f.value])).toEqual([['AUDIO', 'Short now']]);
  });

  it('works out each "mine" move against the order the moves before it leave in Rock', async () => {
    const [a, b, c, d] = order;
    const card = (id: string, itemId: number, afterIds: number[]): MovedConflictCard => ({
      id,
      kind: 'moved',
      itemId,
      title: String(itemId),
      afterIds,
      mineOrder: [],
      theirsOrder: [],
    });
    const cards = [card('m-1', c, [a]), card('m-2', d, [])];
    const draft: OfflineDraft = {
      ...createDraft(MARA, base.channelId, base),
      status: 'review',
      review: { synced: 0, others: 0, othersBy: [], cards, decisions: { 'm-1': 'mine', 'm-2': 'mine' }, applied: [] },
    };
    // Rock keeps its order and checks each move against the activity above, as runMoveActivity does.
    let rockOrder = [...order];
    const wrongBase: string[] = [];
    const t = transport(saved, base);
    t.applyBatch = jest.fn(async (ops: OfflineOp[]): Promise<ApplyOfflineBatchResult> => {
      for (const op of ops) {
        if (op.kind !== 'move' || typeof op.itemId !== 'number') continue;
        const index = rockOrder.indexOf(op.itemId);
        if ((rockOrder[index - 1] ?? null) !== op.baseAfterItemId) wrongBase.push(op.opId);
        rockOrder = orderAfterMoves(rockOrder, [{ opId: op.opId, itemId: op.itemId, direction: op.direction, baseAfterItemId: null }]);
      }
      return { success: true, results: ops.map((op) => ({ opId: op.opId, result: saved(op) })) };
    });

    const outcome = await applyDecisions(draft, t);

    expect(wrongBase).toEqual([]);
    expect(rockOrder.slice(0, 4)).toEqual([d, a, c, b]);
    expect(outcome.draft?.review?.cards ?? []).toEqual([]);
  });

  it('does not count a "mine" move on an activity Rock no longer has as synced', async () => {
    const gone = order[2];
    const draft: OfflineDraft = {
      ...createDraft(MARA, base.channelId, base),
      status: 'review',
      review: {
        synced: 0,
        others: 0,
        othersBy: [],
        cards: [{ id: 'm-1', kind: 'moved', itemId: gone, title: 'x', afterIds: [order[0]], mineOrder: [], theirsOrder: [] }],
        decisions: { 'm-1': 'mine' },
        applied: [],
      },
    };
    const fresh = { ...base, activities: base.activities.filter((act) => act.id !== gone) };
    const outcome = await applyDecisions(draft, transport(saved, fresh));
    expect(outcome.synced).toBe(0);
  });

  it('sends a long offline session in requests the server accepts, in order, and syncs it all', async () => {
    const t = transport();
    const outcome = await syncDraft(manyMoves(MAX_OFFLINE_OPS + 10), t);
    expect(t.batches.map((b) => b.length)).toEqual([MAX_OFFLINE_OPS, 10]);
    expect(t.batches.flat().map((op) => op.opId)).toEqual(Array.from({ length: MAX_OFFLINE_OPS + 10 }, (_, i) => `m${i}`));
    expect(outcome).toMatchObject({ kind: 'synced', draft: null });
  });

  it('keeps on the device only what a later request could not send', async () => {
    const t = transport();
    (t.applyBatch as jest.Mock).mockImplementationOnce(async (ops: OfflineOp[]) => {
      t.batches.push(ops);
      return { success: true, results: ops.map((op) => ({ opId: op.opId, result: saved(op) })) };
    });
    (t.applyBatch as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const outcome = await syncDraft(manyMoves(MAX_OFFLINE_OPS + 10), t);
    expect(outcome.kind).toBe('failed');
    expect(outcome.draft?.failedStage).toBe('sync');
    expect(outcome.draft?.moves.map((m) => m.opId)).toEqual(Array.from({ length: 10 }, (_, i) => `m${MAX_OFFLINE_OPS + i}`));
  });

  it('sends every offline change in one batch with the value it was made against, and clears when all sync', async () => {
    let draft = draftWith([ACT.sermon, 'LIGHTING', 'Preach look, haze off', 'Preach look'], [ACT.sermon, 'DURATION', '46', '45']);
    draft = recordMove(draft, ACT.mc2, 'down', order);
    const t = transport();
    const outcome = await syncDraft(draft, t, (_f, v) => `clean:${v}`);

    expect(t.batches).toHaveLength(1);
    expect(t.batches[0]).toEqual([
      expect.objectContaining({
        kind: 'saveField',
        itemId: ACT.sermon,
        field: 'LIGHTING',
        baseValue: 'Preach look',
        value: 'clean:Preach look, haze off',
      }),
      expect.objectContaining({ kind: 'saveField', itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: 'clean:46' }),
      expect.objectContaining({ kind: 'move', itemId: ACT.mc2, direction: 'down', baseAfterItemId: ACT.slowSongs }),
    ]);
    expect(outcome).toMatchObject({ kind: 'synced', draft: null, synced: 3, leftovers: [] });
  });

  it('turns a field someone else changed into a card with both sides, and keeps it on the device', async () => {
    const draft = draftWith(
      [ACT.sermon, 'LIGHTING', 'Preach look, haze off', 'Preach look'],
      [ACT.mc2, 'AUDIO', 'Handheld 3', 'Handheld 2'],
    );
    const t = transport((op) =>
      op.kind === 'saveField' && op.field === 'LIGHTING'
        ? { status: 'conflict', itemId: ACT.sermon, field: 'LIGHTING', theirs: 'Preach look, side light at 60%', by: PAOLO }
        : saved(op),
    );
    const outcome = await syncDraft(draft, t);
    expect(outcome.kind).toBe('review');
    expect(outcome.synced).toBe(1);
    expect(outcome.draft?.status).toBe('review');
    expect(outcome.draft?.fields).toEqual([]);
    expect(outcome.draft?.review?.cards).toEqual([
      expect.objectContaining({
        kind: 'field',
        itemId: ACT.sermon,
        title: 'Sermon',
        fieldLabel: 'Lighting',
        mine: 'Preach look, haze off',
        theirs: 'Preach look, side light at 60%',
        by: { name: 'Paolo Reyes', at: PAOLO.changedAt },
      }),
    ]);
    expect(outcome.draft?.review?.synced).toBe(1);
  });

  it('turns an edit to an activity someone deleted into one card per activity', async () => {
    const draft = draftWith(
      [ACT.justAMinute, 'AUDIO', 'Video playback, duck walk-in music', 'Video playback'],
      [ACT.justAMinute, 'DURATION', '2', '1'],
    );
    const t = transport((op) => (op.kind === 'saveField' ? { status: 'failed', reason: 'not-found', error: 'gone' } : saved(op)));
    const outcome = await syncDraft(draft, t);
    expect(outcome.kind).toBe('review');
    const cards = outcome.draft!.review!.cards;
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: 'deleted', itemId: ACT.justAMinute, title: 'Just A Minute', durationMinutes: 1 });
    expect((cards[0] as DeletedConflictCard).changes.map((c) => c.label)).toEqual(['Audio', 'Duration']);
  });

  it('turns a move that no longer fits the order into a card with both orders', async () => {
    const draft = recordMove(createDraft(MARA, base.channelId, base), ACT.mc2, 'down', order);
    const theirs = { ...base, activities: [...base.activities].sort((a, b) => (a.id === ACT.mc2 ? -1 : b.id === ACT.mc2 ? 1 : 0)) };
    const t = transport(
      (op) => (op.kind === 'move' ? { status: 'failed', reason: 'conflict', error: 'order changed' } : saved(op)),
      theirs,
    );
    const outcome = await syncDraft(draft, t);
    const card = outcome.draft!.review!.cards[0];
    expect(card).toMatchObject({ kind: 'moved', itemId: ACT.mc2 });
    if (card.kind !== 'moved') throw new Error('expected a moved card');
    expect(card.afterIds.slice(0, 2)).toEqual([ACT.justAMinute, ACT.slowSongs]);
    expect(card.afterIds).toHaveLength(order.indexOf(ACT.mc2) + 1);
    expect(card.mineOrder).toEqual(['Slow Songs', 'Just A Minute', 'MC2', 'Sermon']);
    expect(card.theirsOrder).toEqual(['MC2', 'Runsheet Huddle']);
    expect(outcome.synced).toBe(0);
  });

  it('sends nothing more when the gate refuses: access changed, every change kept', async () => {
    const draft = draftWith([ACT.sermon, 'LIGHTING', 'x', 'y']);
    const refused = { status: 'failed' as const, reason: 'unauthorized' as const, error: 'No edit access.' };
    const t = transport();
    t.applyBatch = jest.fn(async (ops: OfflineOp[]) => ({
      success: false,
      error: 'No edit access.',
      results: ops.map((op) => ({ opId: op.opId, result: refused })),
    }));
    const outcome = await syncDraft(draft, t);
    expect(outcome.kind).toBe('access');
    expect(outcome.draft).toMatchObject({ status: 'access', fields: draft.fields });
    expect(t.loadPlan).not.toHaveBeenCalled();
    expect(t.restores).toEqual([]);
  });

  it('keeps everything when the network fails', async () => {
    const draft = recordMove(draftWith([ACT.sermon, 'LIGHTING', 'x', 'y']), ACT.mc2, 'up', order);
    const t = transport();
    t.applyBatch = jest.fn(async () => {
      throw new Error('Failed to fetch');
    });
    const outcome = await syncDraft(draft, t);
    expect(outcome.kind).toBe('failed');
    expect(outcome.draft).toMatchObject({ status: 'failed', failedStage: 'sync', fields: draft.fields, moves: draft.moves });
  });

  it('keeps only what Rock did not take when some changes fail, with the clean ones counted', async () => {
    const draft = draftWith([ACT.sermon, 'LIGHTING', 'x', 'y'], [ACT.mc2, 'AUDIO', 'a', 'b']);
    // Meanwhile someone else changed the Sermon audio note.
    const fresh = {
      ...base,
      activities: base.activities.map((a) => (a.id === ACT.sermon ? { ...a, fields: { ...a.fields, AUDIO: 'theirs' } } : a)),
    };
    const t = transport(
      (op) =>
        op.kind === 'saveField' && op.field === 'AUDIO' ? { status: 'failed', reason: 'rock-error', error: 'Rock is down' } : saved(op),
      fresh,
    );
    const outcome = await syncDraft(draft, t);
    expect(outcome.kind).toBe('failed');
    expect(outcome.synced).toBe(1);
    expect(outcome.draft?.fields.map((f) => f.field)).toEqual(['AUDIO']);
    expect(outcome.draft?.review?.others).toBe(1);

    // Trying again sends only what is left, and does not count others' changes twice.
    const retry = transport(
      (op) => ({ status: 'conflict', itemId: ACT.mc2, field: (op as { field: string }).field, theirs: 'c', by: PAOLO }),
      fresh,
    );
    const again = await syncDraft(outcome.draft!, retry);
    expect(retry.batches[0]).toEqual([
      expect.objectContaining({ kind: 'saveField', itemId: ACT.mc2, field: 'AUDIO', baseValue: 'b', value: 'a' }),
    ]);
    expect(again.kind).toBe('review');
    expect(again.draft?.review?.others).toBe(1);
    expect(again.draft?.review?.synced).toBe(1);
  });

  it('hands back a value Rock refuses for good instead of failing on every Try again', async () => {
    const draft = draftWith([ACT.sermon, 'LIGHTING', 'x', 'y'], [ACT.mc2, 'AUDIO', 'a', 'b']);
    const t = transport((op) =>
      op.kind === 'saveField' && op.field === 'AUDIO'
        ? { status: 'failed', reason: 'invalid', error: 'This field cannot be edited.' }
        : saved(op),
    );
    const outcome = await syncDraft(draft, t);
    expect(outcome.kind).toBe('synced');
    expect(outcome.draft).toBeNull();
    expect(outcome.rejected).toEqual([expect.objectContaining({ itemId: ACT.mc2, field: 'AUDIO', value: 'a', base: 'b' })]);
  });

  it('rebases what stays on the plan Rock holds now, and keeps what a deleted activity needs on its card', async () => {
    const draft = draftWith([ACT.justAMinute, 'AUDIO', 'Duck walk-in', 'Video playback'], [ACT.sermon, 'LIGHTING', 'x', 'y']);
    const fresh = {
      ...base,
      activities: base.activities
        .filter((a) => a.id !== ACT.justAMinute)
        .map((a) => (a.id === ACT.sermon ? { ...a, fields: { ...a.fields, LIGHTING: 'x' } } : a)),
    };
    const t = transport(
      (op) =>
        op.kind === 'saveField' && op.itemId === ACT.justAMinute ? { status: 'failed', reason: 'not-found', error: 'gone' } : saved(op),
      fresh,
    );
    const outcome = await syncDraft(draft, t);
    expect(outcome.kind).toBe('review');
    expect(outcome.draft?.base.activities.map((a) => a.id)).toEqual(fresh.activities.map((a) => a.id));
    expect(outcome.draft?.base.activities.find((a) => a.id === ACT.sermon)?.fields.LIGHTING).toBe('x');
    const card = outcome.draft!.review!.cards[0] as DeletedConflictCard;
    expect(card.restore).toMatchObject({
      title: 'Just A Minute',
      durationMinutes: 1,
      afterIds: [ACT.mc2, ACT.slowSongs, 7, 6, 5, 4, 3, 2, 1],
    });
    expect(restoreSnapshot(card, fresh)).toMatchObject({
      title: 'Just A Minute',
      afterItemId: ACT.mc2,
      attributeValues: expect.objectContaining({ AUDIO: 'Duck walk-in' }),
    });
  });

  it('never sends a value that fails a client check, and hands it back', async () => {
    const draft = draftWith([ACT.sermon, 'ACTIVITYTITLE', '', 'Sermon'], [ACT.sermon, 'LIGHTING', 'x', 'y']);
    const t = transport();
    const outcome = await syncDraft(draft, t);
    expect(t.batches[0].map((op) => (op.kind === 'saveField' ? op.field : op.kind))).toEqual(['LIGHTING']);
    expect(outcome.kind).toBe('synced');
    expect(outcome.leftovers.map((f) => f.field)).toEqual(['ACTIVITYTITLE']);
  });

  it("counts what others changed meanwhile, leaving out this person's own changes", () => {
    const fresh: ServicePlan = {
      ...base,
      activities: base.activities
        .filter((a) => a.id !== ACT.wrapUp)
        .map((a) => (a.id === ACT.sermon ? { ...a, fields: { ...a.fields, LIGHTING: 'mine', AUDIO: 'theirs' } } : a)),
    };
    const count = countOthersChanges(base, fresh, { fields: new Set([`${ACT.sermon}|LIGHTING`]), items: new Set() });
    // Sermon audio, and the deleted wrap-up.
    expect(count).toBe(2);
    expect(countOthersChanges(base, null, { fields: new Set(), items: new Set() })).toBe(0);
  });
});

describe('applyDecisions', () => {
  async function review(reply: Reply): Promise<OfflineDraft> {
    let draft = draftWith(
      [ACT.sermon, 'LIGHTING', 'Preach look, haze off', 'Preach look'],
      [ACT.justAMinute, 'AUDIO', 'Video playback, duck walk-in music', 'Video playback'],
    );
    draft = recordMove(draft, ACT.mc2, 'down', order);
    const outcome = await syncDraft(draft, transport(reply));
    return outcome.draft!;
  }
  const conflicts: Reply = (op) => {
    if (op.kind === 'saveField' && op.itemId === ACT.sermon)
      return { status: 'conflict', itemId: ACT.sermon, field: 'LIGHTING', theirs: 'Side light', by: PAOLO };
    if (op.kind === 'saveField' && op.itemId === ACT.justAMinute) return { status: 'failed', reason: 'not-found', error: 'gone' };
    if (op.kind === 'move') return { status: 'failed', reason: 'conflict', error: 'order changed' };
    return saved(op);
  };
  const decide = (draft: OfflineDraft, choice: 'mine' | 'theirs'): OfflineDraft => ({
    ...draft,
    review: { ...draft.review!, decisions: Object.fromEntries(draft.review!.cards.map((c) => [c.id, choice])) },
  });

  it('does nothing until every card is decided', async () => {
    const draft = await review(conflicts);
    const t = transport();
    const outcome = await applyDecisions(draft, t);
    expect(outcome.kind).toBe('review');
    expect(outcome.draft).toBe(draft);
    expect(t.applyBatch).not.toHaveBeenCalled();
  });

  it('"theirs" everywhere sends nothing and clears the device copy', async () => {
    const draft = decide(await review(conflicts), 'theirs');
    const t = transport();
    const outcome = await applyDecisions(draft, t);
    expect(outcome).toMatchObject({ kind: 'synced', draft: null });
    expect(t.applyBatch).not.toHaveBeenCalled();
  });

  it('"mine" writes over theirs knowingly, restores the deleted activity with the change, and puts the moved one back', async () => {
    const draft = decide(await review(conflicts), 'mine');
    const fresh = { ...base, activities: base.activities.filter((a) => a.id !== ACT.justAMinute) };
    // After the restore Rock holds Just A Minute again, as 3001, but after MC2.
    const jam = base.activities.find((a) => a.id === ACT.justAMinute)!;
    const ids = fresh.activities.map((a) => a.id);
    const afterRestore = {
      ...base,
      activities: [
        ...fresh.activities.slice(0, ids.indexOf(ACT.mc2) + 1),
        { ...jam, id: 3001 },
        ...fresh.activities.slice(ids.indexOf(ACT.mc2) + 1),
      ],
    };
    const t = transport(saved, fresh);
    t.loadPlan = jest.fn().mockResolvedValueOnce(fresh).mockResolvedValue(afterRestore);
    const outcome = await applyDecisions(draft, t);

    // Brought back as an add after MC2, then its fields on the new row, in a batch of its own.
    const [add, ...fields] = t.batches[0];
    expect(add).toMatchObject({ kind: 'add', title: 'Just A Minute', durationMinutes: 1, afterItemId: ACT.mc2 });
    expect(fields).toContainEqual(
      expect.objectContaining({ kind: 'saveField', itemId: (add as { clientId: string }).clientId, field: 'AUDIO', baseValue: '', value: 'Video playback, duck walk-in music' }),
    );
    expect(t.rock.size).toBe(1);
    const ops = t.batches[1];
    expect(ops).toContainEqual(
      expect.objectContaining({
        kind: 'saveField',
        itemId: ACT.sermon,
        field: 'LIGHTING',
        baseValue: 'Side light',
        value: 'Preach look, haze off',
      }),
    );
    // MC2 goes after the restored Just A Minute, where this person put it: one step down.
    expect(ops.filter((op) => op.kind === 'move')).toEqual([
      expect.objectContaining({ itemId: ACT.mc2, direction: 'down', baseAfterItemId: ACT.slowSongs }),
    ]);
    expect(outcome).toMatchObject({ kind: 'synced', draft: null });
  });

  it('keeps every choice when applying fails, and does not restore twice on Try again', async () => {
    const draft = decide(await review(conflicts), 'mine');
    const fresh = { ...base, activities: base.activities.filter((a) => a.id !== ACT.justAMinute) };
    const jam = base.activities.find((a) => a.id === ACT.justAMinute)!;
    const ids = fresh.activities.map((a) => a.id);
    const created = {
      ...base,
      activities: [...fresh.activities.slice(0, ids.indexOf(ACT.mc2) + 1), { ...jam, id: 3001 }, ...fresh.activities.slice(ids.indexOf(ACT.mc2) + 1)],
    };
    const t = transport(saved, fresh);
    t.loadPlan = jest.fn().mockResolvedValueOnce(fresh).mockResolvedValue(created);
    const real = (t.applyBatch as jest.Mock).getMockImplementation()!;
    // The restore lands; the decisions batch after it does not.
    (t.applyBatch as jest.Mock).mockImplementation(async (ops: OfflineOp[]) => {
      if (ops.some((op) => op.kind === 'add')) return real(ops);
      throw new Error('Failed to fetch');
    });
    const progress: OfflineDraft[] = [];
    const failed = await applyDecisions(draft, t, undefined, (d) => void progress.push(d));
    expect(failed.kind).toBe('failed');
    expect(failed.draft).toMatchObject({ status: 'failed', failedStage: 'apply' });
    expect(failed.draft?.review?.decisions).toEqual(draft.review?.decisions);
    expect(failed.draft?.review?.applied).toHaveLength(1);
    expect(failed.draft?.review?.restoring).toEqual([]);
    // Saved as on its way before the restore was sent, then as applied once it landed.
    expect(progress.map((d) => [d.review?.restoring?.length, d.review?.applied.length])).toEqual([
      [1, 0],
      [0, 1],
    ]);

    expect(failed.draft?.review?.restoredIds).toEqual({ [ACT.justAMinute]: 3001 });

    const retry = transport(saved, created, t.rock);
    const outcome = await applyDecisions(failed.draft!, retry);
    expect(retry.restores).toEqual([]);
    expect(t.rock.size).toBe(1);
    // MC2 still goes after the activity the first run brought back.
    expect(retry.batches.at(-1)!.filter((op) => op.kind === 'move')).toEqual([
      expect.objectContaining({ itemId: ACT.mc2, direction: 'down', baseAfterItemId: ACT.slowSongs }),
    ]);
    expect(outcome.kind).toBe('synced');
  });

  describe('a restore whose answer was lost', () => {
    const fresh = { ...base, activities: base.activities.filter((a) => a.id !== ACT.justAMinute) };
    const jam = base.activities.find((a) => a.id === ACT.justAMinute)!;
    const ids = fresh.activities.map((a) => a.id);
    // Rock after the restore landed: Just A Minute back as 3001, after MC2.
    const created = {
      ...base,
      activities: [...fresh.activities.slice(0, ids.indexOf(ACT.mc2) + 1), { ...jam, id: 3001 }, ...fresh.activities.slice(ids.indexOf(ACT.mc2) + 1)],
    };

    async function lostAnswer() {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh);
      loseAnswerOnce(t);
      const progress: OfflineDraft[] = [];
      const failed = await applyDecisions(draft, t, undefined, (d) => void progress.push(d));
      return { failed, progress, t };
    }

    it('is kept on the device as on its way before it is sent, and stays so when no answer comes back', async () => {
      const { failed, progress, t } = await lostAnswer();
      const card = failed.draft!.review!.cards.find((c) => c.kind === 'deleted')!;
      expect(progress).toHaveLength(1);
      expect(progress[0].review?.restoring).toEqual([card.id]);
      expect(t.rock.size).toBe(1);
      expect(failed.kind).toBe('failed');
      expect(failed.draft?.review?.applied).toEqual([]);
      expect(failed.draft?.review?.restoring).toEqual([card.id]);
    });

    it('Try again sends the same restore, which Rock finds instead of adding the activity twice', async () => {
      const { failed, t } = await lostAnswer();
      const retry = transport(saved, created, t.rock);
      const outcome = await applyDecisions(failed.draft!, retry);
      expect(retry.restores.map((op) => op.opId)).toEqual(t.restores.map((op) => op.opId));
      expect(t.rock.size).toBe(1);
      expect(outcome).toMatchObject({ kind: 'synced', draft: null });
      // MC2 goes after the activity that restore created.
      expect(retry.batches.at(-1)!.filter((op) => op.kind === 'move')).toEqual([
        expect.objectContaining({ itemId: ACT.mc2, direction: 'down', baseAfterItemId: ACT.slowSongs }),
      ]);
    });

    it('a tab closed before the answer was saved sends the same restore from the device copy', async () => {
      const { progress, t } = await lostAnswer();
      // The device copy as it was when the restore went out: that is all a reloaded tab has.
      const retry = transport(saved, created, t.rock);
      const outcome = await applyDecisions(progress[0], retry);
      expect(retry.restores.map((op) => op.opId)).toEqual(t.restores.map((op) => op.opId));
      expect(t.rock.size).toBe(1);
      expect(outcome.kind).toBe('synced');
    });

    const answerAdd = (result: OfflineOpResult['result']) => async (ops: OfflineOp[]) => ({
      success: false,
      results: ops.map((op) => ({ opId: op.opId, result })),
    });

    it('asks the card again when Rock refuses the activity for good: it added nothing and Try again cannot help', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const card = draft.review!.cards.find((c) => c.kind === 'deleted')!;
      const t = transport(saved, fresh);
      (t.applyBatch as jest.Mock).mockImplementationOnce(answerAdd({ status: 'failed', reason: 'rejected', error: 'Title is required.' }));
      const outcome = await applyDecisions(draft, t);
      expect(outcome.kind).toBe('review');
      expect(outcome.draft?.status).toBe('review');
      expect(outcome.draft?.review?.restoring).toEqual([]);
      expect(outcome.draft?.review?.decisions[card.id]).toBeUndefined();
      expect(t.applyBatch).toHaveBeenCalledTimes(1);
    });

    it('keeps the card on mine after a Rock error: the row may be there, unmarked', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const card = draft.review!.cards.find((c) => c.kind === 'deleted')!;
      const t = transport(saved, fresh);
      (t.applyBatch as jest.Mock).mockImplementationOnce(answerAdd({ status: 'failed', reason: 'rock-error', error: 'Rock is busy.' }));
      const failed = await applyDecisions(draft, t);
      expect(failed.kind).toBe('failed');
      expect(failed.draft?.review?.restoring).toEqual([card.id]);
      expect(failed.draft?.review?.applied).toEqual([]);
    });

    it('sends nothing more once the changes are discarded while a restore is on its way', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh);
      let discarded = false;
      const real = (t.applyBatch as jest.Mock).getMockImplementation()!;
      (t.applyBatch as jest.Mock).mockImplementationOnce(async (ops: OfflineOp[]) => {
        discarded = true;
        return real(ops);
      });
      await applyDecisions(draft, t, undefined, undefined, () => discarded);
      expect(t.applyBatch).toHaveBeenCalledTimes(1);
    });

    it('writes the person\'s value over one the new row already holds (a column default)', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh, new Map(), (op) =>
        op.kind === 'saveField' ? { status: 'conflict', itemId: 3001, field: op.field, theirs: 'Default', by: null } : saved(op),
      );
      t.loadPlan = jest.fn().mockResolvedValueOnce(fresh).mockResolvedValue(created);
      const outcome = await applyDecisions(draft, t);
      expect(t.batches[1]).toContainEqual(
        expect.objectContaining({ kind: 'saveField', itemId: 3001, field: 'AUDIO', baseValue: 'Default', value: 'Video playback, duck walk-in music' }),
      );
      expect(t.batches[1].every((op) => op.kind === 'saveField' && op.itemId === 3001 && op.baseValue === 'Default')).toBe(true);
      expect(outcome.kind).toBe('synced');
    });

    it('keeps the card on mine and sends the same restore again when a field of the new row did not save', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh, new Map(), (op) =>
        op.kind === 'saveField' ? { status: 'failed', reason: 'rock-error', error: 'Rock is busy.' } : saved(op),
      );
      const failed = await applyDecisions(draft, t);
      const card = failed.draft!.review!.cards.find((c) => c.kind === 'deleted')!;
      expect(failed.draft).toMatchObject({ status: 'failed', failedStage: 'apply' });
      expect(failed.draft?.review?.restoring).toEqual([card.id]);
      expect(failed.draft?.review?.applied).toEqual([]);

      const retry = transport(saved, created, t.rock);
      const outcome = await applyDecisions(failed.draft!, retry);
      expect(retry.batches[0].map((op) => op.opId)).toEqual(t.batches[0].map((op) => op.opId));
      expect(t.rock.size).toBe(1);
      expect(outcome.kind).toBe('synced');
    });

    it('hands a field of the new row Rock refused for good back to live editing on that row', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh, new Map(), (op) =>
        op.kind === 'saveField' ? { status: 'failed', reason: 'invalid', error: 'This field cannot be edited.' } : saved(op),
      );
      t.loadPlan = jest.fn().mockResolvedValueOnce(fresh).mockResolvedValue(created);
      const outcome = await applyDecisions(draft, t);
      expect(outcome.kind).toBe('synced');
      expect(outcome.rejected).toContainEqual(expect.objectContaining({ itemId: 3001, field: 'AUDIO', key: '3001|AUDIO', base: '' }));
    });

    it('does not work out moves against a plan without the restored row when it cannot be read again', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh);
      t.loadPlan = jest.fn().mockResolvedValueOnce(fresh).mockResolvedValue(null);
      const failed = await applyDecisions(draft, t);
      expect(failed.kind).toBe('failed');
      expect(t.batches).toHaveLength(1);
      expect(failed.draft?.review?.applied).toHaveLength(1);
    });

    it('forgets a restore whose batch Rock refused as a whole: it added nothing', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh);
      (t.applyBatch as jest.Mock).mockImplementationOnce(async () => ({ success: false, error: 'Invalid offline changes.', results: [] }));
      const failed = await applyDecisions(draft, t);
      expect(failed.kind).toBe('review');
      expect(failed.draft?.review?.restoring).toEqual([]);
    });

    it('sends no second restore once the changes are discarded during the first', async () => {
      let draft = draftWith([ACT.justAMinute, 'AUDIO', 'A', 'Video playback'], [ACT.wrapUp, 'AUDIO', 'B', '']);
      const gone: Reply = () => ({ status: 'failed', reason: 'not-found', error: 'gone' });
      draft = decide((await syncDraft(draft, transport(gone, base))).draft!, 'mine');
      const without = { ...base, activities: base.activities.filter((a) => a.id !== ACT.justAMinute && a.id !== ACT.wrapUp) };
      const t = transport(saved, without);
      let discarded = false;
      const real = (t.applyBatch as jest.Mock).getMockImplementation()!;
      (t.applyBatch as jest.Mock).mockImplementationOnce(async (ops: OfflineOp[]) => {
        discarded = true;
        return real(ops);
      });
      await applyDecisions(draft, t, undefined, undefined, () => discarded);
      expect(t.restores).toHaveLength(1);
      expect(t.rock.size).toBe(1);
    });

    it('two deleted activities alike each come back once, even when the second answer is lost', async () => {
      const twinBase = withFields({
        ...base,
        activities: base.activities.map((a) =>
          a.id === ACT.wrapUp ? { ...a, title: jam.title, titleText: jam.titleText, durationMinutes: jam.durationMinutes } : a,
        ),
      });
      let draft = createDraft(MARA, twinBase.channelId, twinBase);
      draft = recordField(draft, { itemId: ACT.justAMinute, field: 'AUDIO', value: 'A', loaded: 'Video playback' });
      draft = recordField(draft, { itemId: ACT.wrapUp, field: 'AUDIO', value: 'B', loaded: '' });
      const gone: Reply = () => ({ status: 'failed', reason: 'not-found', error: 'gone' });
      const both = decide((await syncDraft(draft, transport(gone, twinBase))).draft!, 'mine');
      const without = { ...twinBase, activities: twinBase.activities.filter((a) => a.id !== ACT.justAMinute && a.id !== ACT.wrapUp) };

      const t = transport(saved, without);
      const real = (t.applyBatch as jest.Mock).getMockImplementation()!;
      (t.applyBatch as jest.Mock).mockImplementationOnce(real);
      loseAnswerOnce(t);
      const failed = await applyDecisions(both, t);
      expect(failed.draft?.review?.applied).toHaveLength(1);
      expect(t.rock.size).toBe(2);

      const retry = transport(saved, without, t.rock);
      const outcome = await applyDecisions(failed.draft!, retry);
      expect(t.rock.size).toBe(2);
      expect(outcome.kind).toBe('synced');
    });
  });

  it('restoreSnapshot puts an activity after one brought back before it, in the order they had', async () => {
    let draft = draftWith([ACT.justAMinute, 'AUDIO', 'A', 'Video playback'], [ACT.wrapUp, 'AUDIO', 'B', '']);
    const gone: Reply = () => ({ status: 'failed', reason: 'not-found', error: 'gone' });
    draft = (await syncDraft(draft, transport(gone, base))).draft!;
    const second = draft.review!.cards.find((c) => c.kind === 'deleted' && c.itemId === ACT.wrapUp) as DeletedConflictCard;
    const above = second.restore.afterIds[0];
    const fresh = { ...base, activities: base.activities.filter((a) => a.id !== above && a.id !== ACT.wrapUp) };
    expect(restoreSnapshot(second, fresh).afterItemId).not.toBe(3001);
    expect(restoreSnapshot(second, fresh, new Map([[above, 3001]])).afterItemId).toBe(3001);
  });

  it('does not anchor on an activity brought back earlier that was deleted since', async () => {
    let draft = draftWith([ACT.justAMinute, 'AUDIO', 'A', 'Video playback'], [ACT.wrapUp, 'AUDIO', 'B', '']);
    const gone: Reply = () => ({ status: 'failed', reason: 'not-found', error: 'gone' });
    draft = decide((await syncDraft(draft, transport(gone, base))).draft!, 'mine');
    const second = draft.review!.cards.find((c) => c.kind === 'deleted' && c.itemId === ACT.wrapUp) as DeletedConflictCard;
    const above = second.restore.afterIds[0];
    const first = draft.review!.cards.find((c) => c.kind === 'deleted' && c.itemId !== ACT.wrapUp)!;
    // The first came back as 3001 in an earlier run; someone deleted 3001 since.
    const earlier = { ...draft, review: { ...draft.review!, applied: [first.id], restoredIds: { [above]: 3001 } } };
    const fresh = { ...base, activities: base.activities.filter((a) => a.id !== above && a.id !== ACT.wrapUp) };
    const t = transport(saved, fresh);
    await applyDecisions(earlier, t);
    const add = t.batches[0][0] as Extract<OfflineOp, { kind: 'add' }>;
    expect(add.kind).toBe('add');
    expect(add.afterItemId).not.toBe(3001);
    expect(add.afterItemId).toBe(second.restore.afterIds.find((id) => fresh.activities.some((a) => a.id === id)) ?? null);
  });

  it('restoreOps sends a field the person emptied, so a column default does not stay', () => {
    const snapshot = { title: 'X', durationMinutes: 1, songItemId: null, attributeValues: { AUDIO: '', LIGHTING: '' }, afterItemId: null, position: 0 };
    const ops = restoreOps('d-c', snapshot, (_f, v) => v, new Set(['AUDIO']));
    expect(ops.slice(1)).toEqual([expect.objectContaining({ kind: 'saveField', field: 'AUDIO', value: '' })]);
  });

  it('restoreOps uses the same ids every time for one card, sends rich text prepared, and its fields on the new row', () => {
    const jam = base.activities.find((a) => a.id === ACT.justAMinute)!;
    const snapshot = {
      title: jam.title,
      durationMinutes: 4,
      songItemId: 77,
      attributeValues: { AUDIO: 'Video playback', LIGHTING: '', ACTIVITYTITLE: jam.title, DURATION: '4', SONGITEMID: '12' },
      afterItemId: ACT.mc2,
      position: 9,
    };
    const prepare = (_f: string, v: string) => `clean:${v}`;
    const ops = restoreOps('d-card1', snapshot, prepare);
    expect(restoreOps('d-card1', snapshot, prepare)).toEqual(ops);
    expect(restoreOps('d-card2', snapshot, prepare)[0].opId).not.toBe(ops[0].opId);
    expect(ops).toEqual([
      { opId: 'd-card1-r', kind: 'add', clientId: 'd-card1-r', afterItemId: ACT.mc2, title: `clean:${jam.title}`, durationMinutes: 4 },
      { opId: 'd-card1-f0', kind: 'saveField', itemId: 'd-card1-r', field: 'AUDIO', baseValue: '', value: 'clean:Video playback' },
      { opId: 'd-card1-f1', kind: 'saveField', itemId: 'd-card1-r', field: 'SONGITEMID', baseValue: '', value: 'clean:77' },
    ]);
  });

  it('asks again when the field changed once more before the decision landed', async () => {
    const draft = decide(await review(conflicts), 'theirs');
    const first = draft.review!.cards.find((c) => c.kind === 'field')!;
    const mine = { ...draft, review: { ...draft.review!, decisions: { ...draft.review!.decisions, [first.id]: 'mine' as const } } };
    const t = transport(() => ({ status: 'conflict', itemId: ACT.sermon, field: 'LIGHTING', theirs: 'Even newer', by: PAOLO }));
    const outcome = await applyDecisions(mine, t);
    expect(outcome.kind).toBe('review');
    expect(outcome.draft?.review?.cards).toEqual([expect.objectContaining({ kind: 'field', theirs: 'Even newer' })]);
    expect(outcome.draft?.review?.decisions).toEqual({});
  });

  it('keeps changes typed while the review waited, to send next, instead of dropping them', async () => {
    const reviewed = decide(await review(conflicts), 'theirs');
    const typed = recordField(reviewed, { itemId: ACT.wrapUp, field: 'AUDIO', value: 'Outro music', loaded: '' });
    const t = transport();
    const outcome = await applyDecisions(typed, t);
    expect(outcome.kind).toBe('synced');
    expect(outcome.draft).not.toBeNull();
    expect(outcome.draft).toMatchObject({ status: 'local', review: undefined });
    expect(outcome.draft?.fields).toEqual([expect.objectContaining({ itemId: ACT.wrapUp, field: 'AUDIO', value: 'Outro music' })]);
    // Sending them is the next sync's work.
    const next = await syncDraft(outcome.draft!, t);
    expect(t.batches.at(-1)).toEqual([expect.objectContaining({ kind: 'saveField', itemId: ACT.wrapUp, value: 'Outro music' })]);
    expect(next.kind).toBe('synced');
  });

  it('asks again, as deleted, when the activity of a field card is gone before Apply', async () => {
    const reviewed = await review(conflicts);
    const fieldCardId = reviewed.review!.cards.find((c) => c.kind === 'field')!.id;
    const draft = {
      ...decide(reviewed, 'theirs'),
      review: {
        ...decide(reviewed, 'theirs').review!,
        decisions: { ...decide(reviewed, 'theirs').review!.decisions, [fieldCardId]: 'mine' as const },
      },
    };
    const fresh = { ...base, activities: base.activities.filter((a) => a.id !== ACT.sermon) };
    const t = transport(saved, fresh);
    const outcome = await applyDecisions(draft, t);
    expect(t.applyBatch).not.toHaveBeenCalled();
    expect(outcome.kind).toBe('review');
    expect(outcome.synced).toBe(0);
    expect(outcome.draft?.review?.cards).toEqual([
      expect.objectContaining({
        kind: 'deleted',
        itemId: ACT.sermon,
        changes: [expect.objectContaining({ field: 'LIGHTING', value: 'Preach look, haze off' })],
      }),
    ]);
  });

  it('reports access changed when the gate refuses the decisions', async () => {
    const draft = decide(await review(conflicts), 'mine');
    const t = transport(saved, base);
    (t.applyBatch as jest.Mock).mockImplementation(async (ops: OfflineOp[]) => ({
      success: false,
      error: 'No edit access.',
      results: ops.map((op) => ({ opId: op.opId, result: { status: 'failed', reason: 'unauthorized', error: 'No edit access.' } })),
    }));
    const outcome = await applyDecisions(draft, t);
    expect(outcome.kind).toBe('access');
    expect(outcome.draft?.status).toBe('access');
  });
});

describe('movesToPlace', () => {
  it('steps an activity to sit after an anchor, each step with the activity above it', () => {
    expect(movesToPlace([1, 2, 3, 4], 4, 1)).toEqual([
      { direction: 'up', baseAfterItemId: 3 },
      { direction: 'up', baseAfterItemId: 2 },
    ]);
    expect(movesToPlace([1, 2, 3, 4], 1, 3)).toEqual([
      { direction: 'down', baseAfterItemId: null },
      { direction: 'down', baseAfterItemId: 2 },
    ]);
    expect(movesToPlace([1, 2, 3], 3, null)).toHaveLength(2);
    expect(movesToPlace([1, 2, 3], 2, 1)).toEqual([]);
    expect(movesToPlace([1, 2, 3], 2, 99)).toEqual([]);
    expect(movesToPlace([1, 2, 3], 99, 1)).toEqual([]);
  });

  it('lands where orderAfterMoves says', () => {
    const steps = movesToPlace(order, ACT.mc2, ACT.sermon);
    const after = orderAfterMoves(
      order,
      steps.map((s, i) => ({ opId: String(i), itemId: ACT.mc2, ...s })),
    );
    expect(after.indexOf(ACT.mc2)).toBe(after.indexOf(ACT.sermon) + 1);
  });
});

describe('restoreSnapshot', () => {
  it('puts the activity after the nearest earlier one that still exists, with the change applied', () => {
    const card: DeletedConflictCard = {
      id: 'd',
      kind: 'deleted',
      itemId: ACT.justAMinute,
      title: 'Just A Minute',
      changes: [
        { field: 'AUDIO', label: 'Audio', value: 'Duck walk-in' },
        { field: 'DURATION', label: 'Duration', value: '3' },
        { field: 'ACTIVITYTITLE', label: 'Title', value: 'Just A Minute (short)' },
      ],
      durationMinutes: 1,
      restore: {
        title: 'Just A Minute',
        durationMinutes: 1,
        songItemId: null,
        attributeValues: { AUDIO: 'Video playback', LIGHTING: 'House to 20%' },
        position: 9,
        afterIds: [ACT.mc2, ACT.slowSongs],
      },
    };
    const fresh = { activities: base.activities.filter((a) => a.id !== ACT.justAMinute && a.id !== ACT.mc2) };
    const snap = restoreSnapshot(card, fresh);
    expect(snap).toMatchObject({ title: 'Just A Minute (short)', durationMinutes: 3, afterItemId: ACT.slowSongs, position: 9 });
    expect(snap.attributeValues).toEqual({ AUDIO: 'Duck walk-in', LIGHTING: 'House to 20%' });
  });
});
