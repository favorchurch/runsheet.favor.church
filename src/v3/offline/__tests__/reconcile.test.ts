import type { ApplyOfflineBatchResult, OfflineOp, OfflineOpResult, ServicePlan } from '@/lib/v3/plan/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createDraft, orderAfterMoves, recordField, recordMove } from '../draft';
import { MAX_OFFLINE_OPS } from '@/server-actions/v3/plan/schemas';
import { applyDecisions, countOthersChanges, findRestored, movesToPlace, restoreSnapshot, syncDraft, type OfflineTransport } from '../reconcile';
import type { DeletedConflictCard, OfflineDraft } from '../types';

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

function transport(reply: Reply = saved, fresh: ServicePlan | null = base) {
  const batches: OfflineOp[][] = [];
  const restores: unknown[] = [];
  const t: OfflineTransport & { batches: OfflineOp[][]; restores: unknown[]; loads: number } = {
    batches,
    restores,
    loads: 0,
    applyBatch: jest.fn(async (ops: OfflineOp[]): Promise<ApplyOfflineBatchResult> => {
      batches.push(ops);
      const results = ops.map((op) => ({ opId: op.opId, result: reply(op) }));
      return { success: results.every((r) => r.result.status === 'saved'), results };
    }),
    restore: jest.fn(async (snapshot) => {
      restores.push(snapshot);
      return { status: 'saved' as const, itemId: 3001, history: HISTORY };
    }),
    loadPlan: jest.fn(async () => {
      t.loads += 1;
      return fresh;
    }),
  };
  return t;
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
    expect(t.restore).not.toHaveBeenCalled();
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
    expect(t.restore).not.toHaveBeenCalled();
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

    expect(t.restores).toEqual([
      expect.objectContaining({
        title: 'Just A Minute',
        durationMinutes: 1,
        afterItemId: ACT.mc2,
        attributeValues: expect.objectContaining({ AUDIO: 'Video playback, duck walk-in music' }),
      }),
    ]);
    const ops = t.batches[0];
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
    const t = transport(saved, fresh);
    t.applyBatch = jest.fn(async () => {
      throw new Error('Failed to fetch');
    });
    const progress: OfflineDraft[] = [];
    const failed = await applyDecisions(draft, t, undefined, (d) => void progress.push(d));
    expect(failed.kind).toBe('failed');
    expect(failed.draft).toMatchObject({ status: 'failed', failedStage: 'apply' });
    expect(failed.draft?.review?.decisions).toEqual(draft.review?.decisions);
    expect(failed.draft?.review?.applied).toHaveLength(1);
    expect(failed.draft?.review?.restoring).toEqual({});
    // Saved before the restore was sent, then once it landed.
    expect(progress).toHaveLength(2);
    expect(Object.keys(progress[0].review?.restoring ?? {})).toHaveLength(1);
    expect(progress[1].review?.applied).toHaveLength(1);

    const retry = transport(saved, fresh);
    const outcome = await applyDecisions(failed.draft!, retry);
    expect(retry.restore).not.toHaveBeenCalled();
    expect(outcome.kind).toBe('synced');
  });

  describe('a restore whose answer was lost', () => {
    const fresh = { ...base, activities: base.activities.filter((a) => a.id !== ACT.justAMinute) };
    const jam = base.activities.find((a) => a.id === ACT.justAMinute)!;

    async function lostAnswer() {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh);
      (t.restore as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const progress: OfflineDraft[] = [];
      const failed = await applyDecisions(draft, t, undefined, (d) => void progress.push(d));
      return { failed, progress, t };
    }

    it('is saved as sent before it goes out, and kept when the answer does not come back', async () => {
      const { failed, progress, t } = await lostAnswer();
      expect(t.restore).toHaveBeenCalledTimes(1);
      expect(progress).toHaveLength(1);
      const [cardId] = Object.keys(progress[0].review!.restoring!);
      expect(progress[0].review!.restoring![cardId]).toEqual(fresh.activities.map((a) => a.id));
      expect(failed.kind).toBe('failed');
      expect(failed.draft?.review?.applied).toEqual([]);
      expect(failed.draft?.review?.restoring).toEqual(progress[0].review!.restoring);
    });

    it('is not sent again on Try again when Rock already holds the activity it created', async () => {
      const { failed } = await lostAnswer();
      // Rock created it (as 3001, after MC2) though the answer was lost.
      const ids = fresh.activities.map((a) => a.id);
      const created = {
        ...base,
        activities: [
          ...fresh.activities.slice(0, ids.indexOf(ACT.mc2) + 1),
          { ...jam, id: 3001 },
          ...fresh.activities.slice(ids.indexOf(ACT.mc2) + 1),
        ],
      };
      const retry = transport(saved, created);
      const outcome = await applyDecisions(failed.draft!, retry);
      expect(retry.restore).not.toHaveBeenCalled();
      expect(outcome).toMatchObject({ kind: 'synced', draft: null });
      // MC2 goes after the activity that restore created.
      expect(retry.batches[0].filter((op) => op.kind === 'move')).toEqual([
        expect.objectContaining({ itemId: ACT.mc2, direction: 'down', baseAfterItemId: ACT.slowSongs }),
      ]);
    });

    it('forgets a restore Rock answered as failed: it created nothing to look for', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh);
      (t.restore as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Rock is busy.' });
      const failed = await applyDecisions(draft, t);
      expect(failed.kind).toBe('failed');
      expect(failed.draft?.review?.restoring).toEqual({});
    });

    it('sends nothing more once the changes are discarded while a restore is on its way', async () => {
      const draft = decide(await review(conflicts), 'mine');
      const t = transport(saved, fresh);
      let discarded = false;
      (t.restore as jest.Mock).mockImplementationOnce(async () => {
        discarded = true;
        return { status: 'saved', itemId: 3001, history: HISTORY };
      });
      await applyDecisions(draft, t, undefined, undefined, () => discarded);
      expect(t.restore).toHaveBeenCalledTimes(1);
      expect(t.applyBatch).not.toHaveBeenCalled();
    });

    it('does not take an activity this run already restored for a second one with the same title', async () => {
      // Two deleted activities with the same title and duration.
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
      const reviewed = (await syncDraft(draft, transport(gone, twinBase))).draft!;
      expect(reviewed.review?.cards.filter((c) => c.kind === 'deleted')).toHaveLength(2);
      const both = decide(reviewed, 'mine');
      const without = { ...twinBase, activities: twinBase.activities.filter((a) => a.id !== ACT.justAMinute && a.id !== ACT.wrapUp) };

      // The first restore lands as 3001; the second fails before it reaches Rock.
      const t = transport(saved, without);
      (t.restore as jest.Mock)
        .mockResolvedValueOnce({ status: 'saved', itemId: 3001, history: HISTORY })
        .mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const failed = await applyDecisions(both, t);
      expect(failed.draft?.review?.applied).toHaveLength(1);

      const withFirst = { ...without, activities: [...without.activities, { ...jam, id: 3001 }] };
      const retry = transport(saved, withFirst);
      await applyDecisions(failed.draft!, retry);
      expect(retry.restore).toHaveBeenCalledTimes(1);
    });

    it('is sent again on Try again when Rock does not hold it', async () => {
      const { failed } = await lostAnswer();
      const retry = transport(saved, fresh);
      const outcome = await applyDecisions(failed.draft!, retry);
      expect(retry.restore).toHaveBeenCalledTimes(1);
      expect(outcome.kind).toBe('synced');
    });
  });

  it('findRestored takes only an activity added since, and with two alike only the one where the restore puts it', () => {
    const jam = base.activities.find((a) => a.id === ACT.justAMinute)!;
    const fresh = { ...base, activities: base.activities.filter((a) => a.id !== ACT.justAMinute) };
    const idsWhenSent = fresh.activities.map((a) => a.id);
    const snapshot = { title: jam.title, durationMinutes: jam.durationMinutes, songItemId: null, attributeValues: {}, afterItemId: ACT.mc2, position: 9 };
    const ids = idsWhenSent;
    const at = (id: number, after: number) => {
      const list = [...fresh.activities];
      list.splice(ids.indexOf(after) + 1, 0, { ...jam, id });
      return list;
    };
    expect(findRestored(snapshot, fresh, idsWhenSent)).toBeNull();
    expect(findRestored(snapshot, { activities: at(3001, ACT.mc2) }, idsWhenSent)).toBe(3001);
    expect(findRestored(snapshot, { activities: at(3001, ACT.mc2) }, idsWhenSent, [3001])).toBeNull();
    expect(findRestored({ ...snapshot, durationMinutes: 9 }, { activities: at(3001, ACT.sermon) }, idsWhenSent)).toBeNull();
    // Someone added one alike elsewhere too: the restore's is the one after MC2.
    const two = [...at(3001, ACT.mc2), { ...jam, id: 3002 }];
    expect(findRestored(snapshot, { activities: two }, idsWhenSent)).toBe(3001);
    const neither = [...fresh.activities, { ...jam, id: 3001 }, { ...jam, id: 3002 }];
    expect(findRestored(snapshot, { activities: neither }, idsWhenSent)).toBeNull();
    // Someone changed its minutes, or its title, before Try again: still found where the restore put it.
    const retimed = at(3001, ACT.mc2).map((a) => (a.id === 3001 ? { ...a, durationMinutes: 2 } : a));
    expect(findRestored(snapshot, { activities: retimed }, idsWhenSent)).toBe(3001);
    const renamed = at(3001, ACT.mc2).map((a) => (a.id === 3001 ? { ...a, title: 'JAM', titleText: 'JAM' } : a));
    expect(findRestored(snapshot, { activities: renamed }, idsWhenSent)).toBe(3001);
    // Elsewhere, or with both changed, it is not taken for the restore.
    const elsewhere = at(3001, ACT.sermon).map((a) => (a.id === 3001 ? { ...a, durationMinutes: 2 } : a));
    expect(findRestored(snapshot, { activities: elsewhere }, idsWhenSent)).toBeNull();
    const bothChanged = at(3001, ACT.mc2).map((a) => (a.id === 3001 ? { ...a, title: 'Other', titleText: 'Other', durationMinutes: 7 } : a));
    expect(findRestored(snapshot, { activities: bothChanged }, idsWhenSent)).toBeNull();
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
    t.restore = jest.fn(async () => ({ status: 'failed' as const, reason: 'unauthorized' as const, error: 'No edit access.' }));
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
