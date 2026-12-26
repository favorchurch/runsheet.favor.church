import { anchorsFirst, arrange } from '@/lib/v3/plan/draft/place';
import type { DraftConflict, DraftRowRef, DraftTarget, SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { sectionPlan, SECTION_ROW } from '@/v3/sections/fixtures/rows';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { SaveDraftInputSchema } from '@/server-actions/v3/plan/schemas';
import {
  applyDraft,
  createDraft,
  draftCellMarks,
  draftConflicts,
  draftCount,
  draftErrors,
  draftPlan,
  draftRowMarks,
  dropDraft,
  markSent,
  rebaseDraft,
  redoDraft,
  resolveConflict,
  takeAnswer,
  toSaveInput,
  undoDraft,
  type DraftOp,
  type RunsheetDraft,
} from '../model';

// The schema takes only this number from the module, which otherwise brings in sign-in and Rock.
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ PG_INT4_MAX: 2_147_483_647 }));

const plan = fixturePlan({ canEdit: true, entitled: true });
const ids = plan.activities.map((a) => a.id);

const make = (ops: DraftOp[], on: ServicePlan = plan, draft: RunsheetDraft = createDraft(on, 'key1')) =>
  ops.reduce((next, op) => applyDraft(on, next, op), draft);
const set = (id: number, field: string, value: string): DraftOp => ({ kind: 'set', id, field, value });
const add = (after: number | null, title = 'Baby dedication', minutes = '4'): DraftOp => ({
  kind: 'add',
  after,
  values: { ACTIVITYTITLE: title, DURATION: minutes },
});
const move = (id: number, after: number | null): DraftOp => ({ kind: 'move', id, after });
const remove = (id: number): DraftOp => ({ kind: 'delete', id });

const shown = (draft: RunsheetDraft, on: ServicePlan = plan) => draftPlan(on, draft).activities.map((a) => a.id);
const row = (draft: RunsheetDraft, id: number, on: ServicePlan = plan) => draftPlan(on, draft).activities.find((a) => a.id === id)!;

/** The server's plan after someone else changed one activity. */
function changed(id: number, patch: Partial<ServicePlan['activities'][number]>, on: ServicePlan = plan): ServicePlan {
  return { ...on, loadedAt: '2026-12-13T02:00:00.000Z', activities: on.activities.map((a) => (a.id === id ? { ...a, ...patch } : a)) };
}
function without(id: number, on: ServicePlan = plan): ServicePlan {
  return { ...on, loadedAt: '2026-12-13T02:00:00.000Z', activities: on.activities.filter((a) => a.id !== id) };
}
function reordered(order: number[], on: ServicePlan = plan): ServicePlan {
  return { ...on, loadedAt: '2026-12-13T02:00:00.000Z', activities: order.map((id) => on.activities.find((a) => a.id === id)!) };
}

/** The six changes of the stamped scene t-changed. */
const SIX: DraftOp[] = [
  set(2, 'DURATION', '20'),
  set(ACT.preRoll, 'AUDIO', 'Handheld 2, pad under'),
  set(ACT.mc1, 'DURATION', '4'),
  add(ACT.mc1),
  move(ACT.doorsOpen, 2),
  remove(ACT.justAMinute),
];

describe('counting changes', () => {
  it('counts the six changes of the stamped t-changed scene', () => {
    const draft = make(SIX);
    expect(draftCount(draft)).toBe(6);
    const marks = draftRowMarks(plan, draft);
    expect(marks.get(-1)).toEqual({ isNew: true });
    expect(marks.get(ACT.doorsOpen)).toEqual({ moved: -1 });
    expect(marks.get(ACT.justAMinute)).toEqual({ deleted: true });
    // The row passed by the move is not marked as moved.
    expect(marks.has(ACT.teamsPrep)).toBe(false);
    expect([...draftCellMarks(plan, draft)]).toEqual([
      ['2|DURATION', 'changed'],
      [`${ACT.preRoll}|AUDIO`, 'changed'],
      [`${ACT.mc1}|DURATION`, 'changed'],
    ]);
  });

  it('takes a value typed back to the stored one as no change, however it is written', () => {
    let draft = make([set(ACT.mc1, 'DURATION', '4'), set(ACT.mc1, 'DURATION', '3.000000')]);
    expect(draftCount(draft)).toBe(0);
    expect(toSaveInput(plan, draft)).toBeNull();

    draft = make([set(ACT.mc2, 'DESCRIPTION', 'x'), set(ACT.mc2, 'DESCRIPTION', row(createDraft(plan), ACT.mc2).detail.replace(/strong>/g, 'b>'))]);
    expect(draftCount(draft)).toBe(0);
  });

  it('counts a new row with edits as one change', () => {
    const draft = make([add(ACT.mc1), set(-1, 'ACTIVITYTITLE', 'Welcome'), set(-1, 'PLATFORM', 'Jo Cruz'), set(-1, 'DURATION', '6')]);
    expect(draftCount(draft)).toBe(1);
    expect(toSaveInput(plan, draft)!.newRows).toEqual([
      { clientId: 'n1', afterItemId: ACT.mc1, title: 'Welcome', durationMinutes: 6, songItemId: null, attributeValues: { PLATFORM: 'Jo Cruz' } },
    ]);
    expect(row(draft, -1)).toMatchObject({ titleText: 'Welcome', durationMinutes: 6 });
  });

  it('takes a move there and back as no change', () => {
    expect(draftCount(make([move(ACT.mc2, ACT.mc1), move(ACT.mc2, ACT.slowSongs)]))).toBe(0);
    // Back by moving the neighbour instead.
    expect(draftCount(make([move(ACT.mc2, ACT.mc1), move(ACT.slowSongs, ACT.mc1)]))).toBe(0);
  });

  it('counts a swap of two neighbours as the one that was moved', () => {
    const draft = make([move(ACT.mc2, ACT.mc1)]);
    expect(draftCount(draft)).toBe(1);
    expect(toSaveInput(plan, draft)!.moves).toEqual([{ itemId: ACT.mc2, afterItemId: ACT.mc1 }]);
  });

  it('leaves nothing of a new row that is deleted, and keeps what was put under it in place', () => {
    const only = make([add(ACT.mc1), remove(-1)]);
    expect(draftCount(only)).toBe(0);
    expect(only.edits).toEqual(createDraft(plan, 'key1').edits);

    const two = make([add(ACT.mc1, 'First'), add(-1, 'Second'), remove(-1)]);
    expect(draftCount(two)).toBe(1);
    expect(shown(two).indexOf(-2)).toBe(shown(two).indexOf(ACT.mc1) + 1);
    expect(toSaveInput(plan, two)!.newRows).toEqual([expect.objectContaining({ clientId: 'n2', afterItemId: ACT.mc1 })]);
  });

  it('counts only the delete for a row that was edited and moved first', () => {
    const draft = make([set(ACT.mc2, 'AUDIO', 'x'), move(ACT.mc2, ACT.mc1), remove(ACT.mc2)]);
    expect(draftCount(draft)).toBe(1);
    const input = toSaveInput(plan, draft)!;
    expect([input.fields, input.moves]).toEqual([[], []]);
    expect(input.deletes.map((d) => d.itemId)).toEqual([ACT.mc2]);
    // Restored, the edit and the place are still there.
    expect(draftCount(make([{ kind: 'restore', id: ACT.mc2 }], plan, draft))).toBe(2);
  });
});

describe('the request', () => {
  it('carries the six changes in a shape the server takes', () => {
    const input = toSaveInput(plan, make(SIX))!;
    expect(SaveDraftInputSchema.safeParse(input).success).toBe(true);
    expect(input).toMatchObject({ channelId: plan.channelId, saveKey: 'key1', baseOrder: ids });
    expect(input.fields.map((f) => [f.itemId, f.field, f.baseValue, f.value])).toEqual([
      [2, 'DURATION', '15', '20'],
      [ACT.preRoll, 'AUDIO', 'Video playback', 'Handheld 2, pad under'],
      [ACT.mc1, 'DURATION', '3', '4'],
    ]);
    expect(input.newRows).toEqual([
      { clientId: 'n1', afterItemId: ACT.mc1, title: 'Baby dedication', durationMinutes: 4, songItemId: null, attributeValues: {} },
    ]);
    expect(input.moves).toEqual([{ itemId: ACT.doorsOpen, afterItemId: 2 }]);
    expect(input.deletes).toEqual([{ itemId: ACT.justAMinute, baseFields: expect.objectContaining({ ACTIVITYTITLE: 'Just A Minute', DURATION: '1' }) }]);
  });

  it('places rows so the server arrives at the order shown, over many mixed changes', () => {
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    for (let run = 0; run < 120; run += 1) {
      let draft = createDraft(plan, 'key1');
      for (let step = 0; step < 8; step += 1) {
        const order = shown(draft);
        const id = order[random(order.length)];
        const after = random(4) === 0 ? null : order[random(order.length)];
        const op = [move(id, after), move(id, after), add(after), remove(id)][random(4)];
        draft = applyDraft(plan, draft, op);
      }
      const input = toSaveInput(plan, draft);
      const gone = new Set(Object.keys(draft.edits.deleted).map(Number));
      const want = shown(draft)
        .filter((id) => !gone.has(id))
        .map((id): DraftRowRef => (id < 0 ? `n${-id}` : id));
      if (!input) {
        expect(want).toEqual(ids);
        continue;
      }
      expect(SaveDraftInputSchema.safeParse(input).success).toBe(true);
      // As the server places them: each under its anchor, the anchors first.
      const anchors = new Map<DraftRowRef, DraftRowRef | null>([
        ...input.newRows.map((r) => [r.clientId, r.afterItemId] as const),
        ...input.moves.map((m) => [m.itemId, m.afterItemId] as const),
      ]);
      const placed = anchorsFirst(anchors)!.map((ref) => [ref, anchors.get(ref)!] as const);
      const got = arrange<DraftRowRef>(input.baseOrder, placed, () => true).filter((ref) => typeof ref !== 'number' || !gone.has(ref));
      expect(got).toEqual(want);
    }
  });
});

describe('what is shown', () => {
  it('lays the values over the plan, moves the times, and leaves the plan itself alone', () => {
    const before = JSON.stringify(plan);
    const draft = make([set(ACT.mc1, 'DURATION', '13'), remove(ACT.doorsOpen)]);
    const view = draftPlan(plan, draft);
    // 26 minutes less, 10 more.
    expect(view.plannedEndMinutes).toBe(plan.plannedEndMinutes - 26 + 10);
    expect(shown(draft)).toEqual(ids);
    expect(row(draft, ACT.mc1).fields.DURATION).toBe('13');
    expect(JSON.stringify(plan)).toBe(before);
  });

  it('keeps a duration with seconds to the second through the draft and a kept copy', () => {
    // 4:30 as Rock stores it.
    const draft = make([set(ACT.mc1, 'DURATION', '4.500000'), add(ACT.mc1, 'Prayer', '4.500000')]);
    const kept = rebaseDraft(plan, JSON.parse(JSON.stringify(draft)) as RunsheetDraft);
    expect(row(kept, ACT.mc1).durationMinutes).toBe(4.5);
    const input = toSaveInput(plan, kept)!;
    expect(input.fields[0].value).toBe('4.500000');
    expect(input.newRows[0].durationMinutes).toBe(4.5);
    expect(row(undoDraft(plan, undoDraft(plan, kept)), ACT.mc1).durationMinutes).toBe(3);
  });

  it('names what the server would refuse, first row first, and keeps the last good time', () => {
    const draft = make([add(ACT.sermon, ''), set(ACT.mc1, 'DURATION', 'abc'), set(ACT.mc2, 'ACTIVITYTITLE', ' ')]);
    expect(draftErrors(plan, draft).map((e) => [e.id, e.field])).toEqual([
      [ACT.mc1, 'DURATION'],
      [ACT.mc2, 'ACTIVITYTITLE'],
      [-1, 'ACTIVITYTITLE'],
    ]);
    expect(row(draft, ACT.mc1).durationMinutes).toBe(3);
  });

  it('never takes a restricted field into the draft', () => {
    const draft = make([set(ACT.mc1, 'PreacherNotes', 'secret outline'), add(ACT.mc1), set(-1, 'PreacherNotes', 'secret outline')]);
    expect(draftCount(draft)).toBe(1);
    expect(JSON.stringify(draft)).not.toContain('secret outline');
  });
});

describe('undo and redo', () => {
  it('steps through the draft one change at a time', () => {
    let draft = make(SIX);
    const counts = [];
    for (let i = 0; i < 6; i += 1) {
      draft = undoDraft(plan, draft);
      counts.push(draftCount(draft));
    }
    expect(counts).toEqual([5, 4, 3, 2, 1, 0]);
    expect(shown(draft)).toEqual(ids);
    for (let i = 0; i < 6; i += 1) draft = redoDraft(plan, draft);
    expect(toSaveInput(plan, draft)).toEqual(toSaveInput(plan, make(SIX)));
  });

  it('takes a run of typing back together', () => {
    let draft = createDraft(plan, 'key1');
    for (const value of ['H', 'Ha', 'Haze']) draft = applyDraft(plan, draft, set(ACT.mc1, 'LIGHTING', value), { step: 'mc1' });
    expect(draft.past).toHaveLength(1);
    expect(draftCount(undoDraft(plan, draft))).toBe(0);
  });

  it('does not reuse the id of an undone new row', () => {
    const draft = make([add(ACT.mc1)]);
    const again = make([add(ACT.mc2)], plan, undoDraft(plan, draft));
    expect(toSaveInput(plan, again)!.newRows[0].clientId).toBe('n2');
  });

  it('brings back a dropped draft, and drops one row alone', () => {
    const draft = make(SIX);
    const dropped = dropDraft(plan, draft);
    expect(draftCount(dropped)).toBe(0);
    expect(draftCount(undoDraft(plan, dropped))).toBe(6);
    const one = dropDraft(plan, draft, ACT.doorsOpen);
    expect(draftCount(one)).toBe(5);
    expect(toSaveInput(plan, one)!.moves).toEqual([]);
  });
});

describe('a section group', () => {
  const sections = sectionPlan('free', { canEdit: true });
  const group: DraftOp = {
    kind: 'section',
    fields: [{ id: SECTION_ROW.steadfast, field: 'DURATION', value: '8' }],
    insert: { beforeId: ACT.sermon, title: 'Response', section: { kind: 'none' } },
  };

  it('is one change and one step', () => {
    const draft = make([group], sections);
    expect(draftCount(draft)).toBe(1);
    expect(row(draft, -1, sections)).toMatchObject({ titleText: 'Response', durationMinutes: 0 });
    expect(row(draft, SECTION_ROW.steadfast, sections).durationMinutes).toBe(8);
    const input = toSaveInput(sections, draft)!;
    expect(SaveDraftInputSchema.safeParse(input).success).toBe(true);
    expect(input.groups).toEqual([
      {
        groupId: 'g1',
        fields: [{ itemId: SECTION_ROW.steadfast, field: 'DURATION', baseValue: '10', value: '8' }],
        insert: { title: 'Response', section: { kind: 'none' }, afterItemId: expect.any(Number), beforeItemId: ACT.sermon },
      },
    ]);

    const undone = undoDraft(sections, draft);
    expect(draftCount(undone)).toBe(0);
    expect(row(undone, SECTION_ROW.steadfast, sections).durationMinutes).toBe(10);
  });
});

describe('a newer plan from the server', () => {
  it("fills in around the draft, keeping the person's changes", () => {
    const draft = rebaseDraft(changed(ACT.sermon, { durationMinutes: 50 }), make(SIX));
    const theirs = changed(ACT.sermon, { durationMinutes: 50 });
    expect(draftCount(draft)).toBe(6);
    expect(row(draft, ACT.sermon, theirs).durationMinutes).toBe(50);
    expect(row(draft, ACT.mc1, theirs).durationMinutes).toBe(4);
    expect(draftConflicts(theirs, draft)).toEqual([]);
  });

  it('marks a cell changed on both sides to review, with both values', () => {
    const theirs = changed(ACT.mc1, { durationMinutes: 6 });
    const draft = rebaseDraft(theirs, make([set(ACT.mc1, 'DURATION', '4')]));
    const conflict: DraftConflict = {
      kind: 'value',
      target: { kind: 'field', itemId: ACT.mc1, field: 'DURATION' },
      itemId: ACT.mc1,
      field: 'DURATION',
      yours: '4',
      theirs: '6',
      by: null,
    };
    expect(draftConflicts(theirs, draft)).toEqual([conflict]);
    expect(draftCellMarks(theirs, draft).get(`${ACT.mc1}|DURATION`)).toBe('review');

    const mine = resolveConflict(theirs, draft, conflict, 'mine');
    expect(draftConflicts(theirs, mine)).toEqual([]);
    expect(toSaveInput(theirs, mine)!.fields).toEqual([{ itemId: ACT.mc1, field: 'DURATION', baseValue: '6', value: '4' }]);
    expect(draftCount(resolveConflict(theirs, draft, conflict, 'theirs'))).toBe(0);
  });

  it('drops a change someone else already saved', () => {
    expect(draftCount(rebaseDraft(changed(ACT.mc1, { durationMinutes: 4 }), make([set(ACT.mc1, 'DURATION', '4')])))).toBe(0);
  });

  it('asks about an edited row someone deleted, and can send it again as a new row', () => {
    const theirs = without(ACT.mc1);
    const draft = rebaseDraft(theirs, make([set(ACT.mc1, 'DURATION', '4')]));
    const [conflict] = draftConflicts(theirs, draft);
    expect(conflict).toMatchObject({ kind: 'deleted', itemId: ACT.mc1 });

    const kept = resolveConflict(theirs, draft, conflict, 'mine');
    expect(draftConflicts(theirs, kept)).toEqual([]);
    const input = toSaveInput(theirs, kept)!;
    expect(input.fields).toEqual([]);
    expect(input.newRows).toEqual([expect.objectContaining({ title: 'MC1', durationMinutes: 4, afterItemId: ACT.fastSongs })]);
    expect(draftCount(resolveConflict(theirs, draft, conflict, 'theirs'))).toBe(0);
  });

  it('asks about a row deleted here and changed by someone else', () => {
    const theirs = changed(ACT.mc1, { durationMinutes: 6 });
    const draft = rebaseDraft(theirs, make([remove(ACT.mc1)]));
    const [conflict] = draftConflicts(theirs, draft);
    expect(conflict).toMatchObject({ kind: 'changed', itemId: ACT.mc1, changes: [{ field: 'DURATION', base: '3', theirs: '6' }] });
    const gone = resolveConflict(theirs, draft, conflict, 'mine');
    expect(draftConflicts(theirs, gone)).toEqual([]);
    expect(toSaveInput(theirs, gone)!.deletes[0].baseFields.DURATION).toBe('6');
    expect(draftCount(resolveConflict(theirs, draft, conflict, 'theirs'))).toBe(0);
  });

  it('asks about a row moved two ways, not about rows others only added or removed', () => {
    const mine = make([move(ACT.mc2, ACT.fastSongs)]);
    const elsewhere = reordered([...ids.filter((id) => id !== ACT.mc2), ACT.mc2]);
    const draft = rebaseDraft(elsewhere, mine);
    const [conflict] = draftConflicts(elsewhere, draft);
    expect(conflict).toMatchObject({ kind: 'moved', itemId: ACT.mc2, yoursAfterItemId: ACT.fastSongs, theirsAfterItemId: ACT.wrapUp });
    const kept = resolveConflict(elsewhere, draft, conflict, 'mine');
    expect(draftConflicts(elsewhere, kept)).toEqual([]);
    expect(toSaveInput(elsewhere, kept)!.moves).toEqual([{ itemId: ACT.mc2, afterItemId: ACT.fastSongs }]);
    expect(draftCount(resolveConflict(elsewhere, draft, conflict, 'theirs'))).toBe(0);

    const fewer = without(ACT.sermon);
    expect(draftConflicts(fewer, rebaseDraft(fewer, mine))).toEqual([]);
  });

  it('puts a row whose anchor was deleted under the row above that', () => {
    const theirs = without(ACT.mc1);
    const draft = rebaseDraft(theirs, make([add(ACT.mc1)]));
    expect(toSaveInput(theirs, draft)!.newRows[0].afterItemId).toBe(ACT.fastSongs);
  });
});

describe("the server's answer", () => {
  const by = { personId: 5150, displayName: 'Paolo Reyes', changedAt: '2026-12-13T02:00:00.000Z' };
  const answer = (patch: Partial<Extract<SaveDraftResult, { items: unknown }>>): SaveDraftResult => ({
    status: 'saved',
    items: [],
    conflicts: [],
    newIds: {},
    changes: [],
    history: { recorded: true },
    ...patch,
  });
  const storedAll = (input: SaveDraftInput): SaveDraftResult =>
    answer({
      newIds: Object.fromEntries(input.newRows.map((r, i) => [r.clientId, 900 + i])),
      items: [
        ...input.fields.map((f) => ({ target: { kind: 'field' as const, itemId: f.itemId, field: f.field }, state: 'stored' as const })),
        ...input.newRows.map((r) => ({ target: { kind: 'row' as const, clientId: r.clientId }, state: 'stored' as const })),
        ...input.moves.map((m) => ({ target: { kind: 'move' as const, itemId: m.itemId }, state: 'stored' as const })),
        ...input.deletes.map((d) => ({ target: { kind: 'delete' as const, itemId: d.itemId }, state: 'stored' as const })),
      ],
    });

  it('empties the draft and puts everything stored into the plan', () => {
    const draft = make(SIX);
    const want = draftPlan(plan, draft)
      .activities.filter((a) => a.id !== ACT.justAMinute)
      .map((a) => [a.id === -1 ? 900 : a.id, a.titleText, a.durationMinutes, a.plannedStartMinutes]);
    const taken = takeAnswer(plan, draft, storedAll(toSaveInput(plan, draft)!));
    expect(draftCount(taken.draft)).toBe(0);
    expect(taken.draft.saveKey).not.toBe('key1');
    expect(taken.draft.past).toEqual([]);
    expect(taken.plan.activities.map((a) => [a.id, a.titleText, a.durationMinutes, a.plannedStartMinutes])).toEqual(want);
  });

  it('keeps what was not stored, under the same key, and unmarks what was', () => {
    const draft = make([set(ACT.mc1, 'DURATION', '4'), set(ACT.mc2, 'AUDIO', 'x'), add(ACT.mc1)]);
    const taken = takeAnswer(
      plan,
      draft,
      answer({
        status: 'partial',
        newIds: { n1: 900 },
        items: [
          { target: { kind: 'field', itemId: ACT.mc1, field: 'DURATION' }, state: 'stored' },
          { target: { kind: 'field', itemId: ACT.mc2, field: 'AUDIO' }, state: 'not-stored', error: 'Rock said no.' },
          { target: { kind: 'row', clientId: 'n1' }, state: 'not-stored', error: 'Saved, but not yet in its place.' },
        ],
      }),
    );
    expect(taken.draft.saveKey).toBe('key1');
    expect(draftCount(taken.draft)).toBe(2);
    expect([...draftCellMarks(taken.plan, taken.draft)]).toEqual([[`${ACT.mc2}|AUDIO`, 'notSaved']]);
    // The made row goes on under its real id, still to be put in its place.
    const input = toSaveInput(taken.plan, taken.draft)!;
    expect(input.newRows).toEqual([]);
    expect(input.moves).toEqual([{ itemId: 900, afterItemId: ACT.mc1 }]);
    expect(draftRowMarks(taken.plan, taken.draft).get(900)?.notSaved).toBe('Saved, but not yet in its place.');
    expect(taken.plan.activities.find((a) => a.id === ACT.mc1)?.durationMinutes).toBe(4);
  });

  it('keeps the draft for review with who saved, when nothing was written', () => {
    const draft = make([set(ACT.mc1, 'DURATION', '4')]);
    const conflict: DraftConflict = {
      kind: 'value',
      target: { kind: 'field', itemId: ACT.mc1, field: 'DURATION' },
      itemId: ACT.mc1,
      field: 'DURATION',
      yours: '4',
      theirs: '6',
      by,
    };
    const taken = takeAnswer(
      plan,
      draft,
      answer({ status: 'review', conflicts: [conflict], items: [{ target: conflict.target, state: 'review' }] }),
    );
    expect(draftCount(taken.draft)).toBe(1);
    expect(draftConflicts(taken.plan, taken.draft)).toEqual([conflict]);
    // The newer plan arrives: the name stays.
    const theirs = changed(ACT.mc1, { durationMinutes: 6 });
    expect(draftConflicts(theirs, rebaseDraft(theirs, taken.draft))).toEqual([conflict]);
  });

  const partly = (stored: DraftTarget[], failed: DraftTarget, newIds: Record<string, number> = {}): SaveDraftResult =>
    answer({
      status: 'partial',
      newIds,
      items: [
        ...stored.map((target) => ({ target, state: 'stored' as const })),
        { target: failed, state: 'not-stored' as const },
      ],
    });
  const duration: DraftTarget = { kind: 'field', itemId: ACT.mc1, field: 'DURATION' };
  const audio: DraftTarget = { kind: 'field', itemId: ACT.mc2, field: 'AUDIO' };

  it('counts a cell or a place as a new change only after it was stored', () => {
    const draft = make([set(ACT.mc1, 'DURATION', '4'), set(ACT.mc2, 'AUDIO', 'x'), move(ACT.sermon, ACT.mc1)]);
    expect(draft.editNumbers).toEqual({});
    const moved: DraftTarget = { kind: 'move', itemId: ACT.sermon };
    const taken = takeAnswer(plan, markSent(draft), partly([duration, moved], audio));
    expect(taken.draft.saveKey).toBe('key1');
    expect(taken.draft.editNumbers).toEqual({ [`field|${ACT.mc1}|DURATION`]: 1, [`move|${ACT.sermon}`]: 1 });

    const again = make([set(ACT.mc1, 'DURATION', '5'), move(ACT.sermon, ACT.mc2)], taken.plan, taken.draft);
    const input = toSaveInput(taken.plan, again)!;
    // What was not stored is the same change when it is sent again: it carries no number.
    expect(input.fields.map((f) => [f.field, f.edit])).toEqual([
      ['AUDIO', undefined],
      ['DURATION', 1],
    ]);
    expect(input.moves).toEqual([{ itemId: ACT.sermon, afterItemId: ACT.mc2, edit: 1 }]);
    // The server's schema keeps the number.
    expect(SaveDraftInputSchema.parse(input)).toEqual(input);
  });

  it('keeps the number through a send with no answer, until the plan shows it arrived', () => {
    const sent = markSent(make([set(ACT.mc1, 'DURATION', '4')]));
    expect(sent.editNumbers).toEqual({});
    expect(markSent(sent).editNumbers).toEqual({});
    const arrived = rebaseDraft(changed(ACT.mc1, { durationMinutes: 4 }), sent);
    expect(arrived.editNumbers).toEqual({ [`field|${ACT.mc1}|DURATION`]: 1 });
    expect(arrived.unanswered).toEqual([]);
  });

  it('gives a section change made again, after one was stored, a new groupId', () => {
    const sections = sectionPlan('free', { canEdit: true });
    const length = (value: string): DraftOp => ({ kind: 'section', fields: [{ id: SECTION_ROW.steadfast, field: 'DURATION', value }] });
    const draft = make([length('8'), set(ACT.mc2, 'AUDIO', 'x')], sections);
    const [first] = toSaveInput(sections, draft)!.groups;
    const taken = takeAnswer(sections, markSent(draft), partly([{ kind: 'group', groupId: first.groupId }], audio));
    expect(taken.draft.saveKey).toBe('key1');
    const again = make([length('7')], taken.plan, taken.draft);
    const [second] = toSaveInput(taken.plan, again)!.groups;
    expect(second.groupId).not.toBe(first.groupId);
  });

  it('after no answer, does not ask the person about their own write', () => {
    const sent = markSent(make([set(ACT.mc1, 'DURATION', '4')]));
    const arrived = changed(ACT.mc1, { durationMinutes: 4 });
    expect(draftCount(rebaseDraft(arrived, sent))).toBe(0);

    // Typed on before the newer plan came: it is a change over what was sent.
    const further = make([set(ACT.mc1, 'DURATION', '5')], plan, sent);
    const draft = rebaseDraft(arrived, further);
    expect(draftConflicts(arrived, draft)).toEqual([]);
    expect(toSaveInput(arrived, draft)!.fields[0]).toMatchObject({ baseValue: '4', value: '5' });
  });

  it('after no answer, sends a value typed back over what may be stored', () => {
    const back = make([set(ACT.mc1, 'DURATION', '3')], plan, markSent(make([set(ACT.mc1, 'DURATION', '4')])));
    expect(draftCount(back)).toBe(1);
    expect(toSaveInput(plan, back)!.fields[0]).toMatchObject({ baseValue: '4', value: '3' });
    // It never reached Rock: nothing is left to send.
    expect(draftCount(rebaseDraft({ ...plan, loadedAt: '2026-12-13T02:00:00.000Z' }, back))).toBe(0);
  });
});

describe('found by the self-review', () => {
  const sections = sectionPlan('free', { canEdit: true });
  const STEADFAST = SECTION_ROW.steadfast;
  const reply = (patch: Partial<Extract<SaveDraftResult, { items: unknown }>>): SaveDraftResult => ({
    status: 'review',
    items: [],
    conflicts: [],
    newIds: {},
    changes: [],
    history: { recorded: true },
    ...patch,
  });
  const cells = (...fields: Array<[number, string]>): DraftOp => ({
    kind: 'section',
    fields: fields.map(([id, value]) => ({ id, field: 'DURATION', value })),
  });
  const newHeading: DraftOp = { kind: 'section', fields: [], insert: { beforeId: ACT.sermon, title: 'Response', section: { kind: 'none' } } };

  it('keeps what is typed into a cell a section change writes, also on a new row', () => {
    const draft = make([add(STEADFAST), cells([-1, '10']), set(-1, 'DURATION', '7')], sections);
    expect(toSaveInput(sections, draft)!.groups[0].fields[0].value).toBe('7');
    expect(row(draft, -1, sections).durationMinutes).toBe(7);
  });

  it('sends no empty group when every row it writes is deleted, and Restore brings it back', () => {
    const draft = make([cells([STEADFAST, '8']), remove(STEADFAST)], sections);
    expect(draftCount(draft)).toBe(1);
    const input = toSaveInput(sections, draft)!;
    expect(input.groups).toEqual([]);
    expect(SaveDraftInputSchema.safeParse(input).success).toBe(true);
    expect(draftCount(make([{ kind: 'restore', id: STEADFAST }], sections, draft))).toBe(1);
  });

  it('takes only the deleted row out of a section change', () => {
    const draft = make([add(SECTION_ROW.evenHere), cells([-1, '10'], [STEADFAST, '8']), remove(-1)], sections);
    expect(draftCount(draft)).toBe(1);
    expect(toSaveInput(sections, draft)!.groups[0].fields.map((f) => f.itemId)).toEqual([STEADFAST]);
  });

  it('proves nothing from a plan older than the one the draft stood on', () => {
    const newer = changed(ACT.mc1, { durationMinutes: 6 });
    const draft = make([set(ACT.mc1, 'DURATION', '3')], newer);
    expect(draftCount(rebaseDraft(plan, draft))).toBe(1);
    expect(draftCount(applyDraft(plan, draft, set(ACT.mc2, 'AUDIO', 'x')))).toBe(2);
  });

  it('after no answer, sends an undone value back over what may be stored', () => {
    const undone = undoDraft(plan, markSent(make([set(ACT.mc1, 'DURATION', '4')])));
    expect(draftCount(undone)).toBe(1);
    expect(toSaveInput(plan, undone)!.fields).toEqual([{ itemId: ACT.mc1, field: 'DURATION', baseValue: '4', value: '3' }]);
  });

  it('leaves nothing behind of a row whose delete was stored', () => {
    const draft = make([set(ACT.mc2, 'AUDIO', 'x'), move(ACT.mc2, ACT.mc1), remove(ACT.mc2), set(ACT.mc1, 'DURATION', '4')]);
    const taken = takeAnswer(
      plan,
      draft,
      reply({
        status: 'partial',
        items: [
          { target: { kind: 'delete', itemId: ACT.mc2 }, state: 'stored' },
          { target: { kind: 'field', itemId: ACT.mc1, field: 'DURATION' }, state: 'not-stored' },
        ],
      }),
    );
    expect(draftCount(taken.draft)).toBe(1);
    expect(draftConflicts(taken.plan, taken.draft)).toEqual([]);
  });

  it('keeps all a new row was to hold when a review names it and does not say it is stored', () => {
    const draft = make([{ kind: 'add', after: ACT.mc1, values: { ACTIVITYTITLE: 'Baby dedication', DURATION: '4', AUDIO: 'Mic 3' } }]);
    const taken = takeAnswer(plan, draft, reply({ newIds: { n1: 900 }, items: [{ target: { kind: 'row', clientId: 'n1' }, state: 'not-stored' }] }));
    const input = toSaveInput(taken.plan, taken.draft)!;
    expect(input.newRows).toEqual([]);
    expect(input.fields).toEqual(
      expect.arrayContaining([
        { itemId: 900, field: 'DURATION', baseValue: null, value: '4' },
        { itemId: 900, field: 'AUDIO', baseValue: null, value: 'Mic 3' },
      ]),
    );
    expect(draftPlan(taken.plan, taken.draft).activities.find((a) => a.id === 900)).toMatchObject({ titleText: 'Baby dedication', durationMinutes: 4 });
  });

  it('asks about a cell of a made row that someone else has changed', () => {
    const conflict: DraftConflict = {
      kind: 'value',
      target: { kind: 'row', clientId: 'n1' },
      itemId: 900,
      field: 'ACTIVITYTITLE',
      yours: 'Baby dedication',
      theirs: 'Offering',
      by: null,
    };
    const taken = takeAnswer(
      plan,
      make([add(ACT.mc1)]),
      reply({ newIds: { n1: 900 }, items: [{ target: conflict.target, state: 'review' }], conflicts: [conflict] }),
    );
    expect(taken.plan.activities.find((a) => a.id === 900)?.titleText).toBe('Offering');
    const [asked] = draftConflicts(taken.plan, taken.draft);
    expect(asked).toMatchObject({ kind: 'value', itemId: 900, target: { kind: 'field', itemId: 900, field: 'ACTIVITYTITLE' } });
    const mine = resolveConflict(taken.plan, taken.draft, asked, 'mine');
    expect(toSaveInput(taken.plan, mine)!.fields).toEqual(
      expect.arrayContaining([{ itemId: 900, field: 'ACTIVITYTITLE', baseValue: 'Offering', value: 'Baby dedication' }]),
    );
  });

  it('does not show twice a made row the plan already has', () => {
    const read: ServicePlan = { ...plan, loadedAt: '2026-12-13T02:00:00.000Z', activities: [...plan.activities, { ...plan.activities[0], id: 900 }] };
    const draft = rebaseDraft(read, markSent(make([add(ACT.mc1)])));
    for (const state of ['stored', 'not-stored'] as const) {
      const taken = takeAnswer(read, draft, reply({ status: 'partial', newIds: { n1: 900 }, items: [{ target: { kind: 'row', clientId: 'n1' }, state }] }));
      expect(taken.plan.activities.filter((a) => a.id === 900)).toHaveLength(1);
    }
  });

  it('counts an unanswered change as stored once a later answer finds nothing of it', () => {
    const sent = markSent(make([set(ACT.mc1, 'DURATION', '4')]));
    const draft = make([set(ACT.mc2, 'AUDIO', 'x')], plan, dropDraft(plan, sent, ACT.mc1));
    const target: DraftTarget = { kind: 'field', itemId: ACT.mc2, field: 'AUDIO' };
    const taken = takeAnswer(plan, draft, reply({ status: 'partial', items: [{ target, state: 'not-stored' }] }));
    expect(taken.draft.editNumbers).toEqual({ [`field|${ACT.mc1}|DURATION`]: 1 });
  });

  it('counts an unanswered value as stored when the plan shows it, though it was typed on since', () => {
    const further = make([set(ACT.mc1, 'DURATION', '5')], plan, markSent(make([set(ACT.mc1, 'DURATION', '4')])));
    const arrived = changed(ACT.mc1, { durationMinutes: 4 });
    expect(toSaveInput(arrived, rebaseDraft(arrived, further))!.fields).toEqual([
      { itemId: ACT.mc1, field: 'DURATION', baseValue: '4', value: '5', edit: 1 },
    ]);
  });

  it('removes a heading as one change, and drops the row once the server has', () => {
    const draft = make([{ kind: 'section', fields: [], remove: { id: SECTION_ROW.welcome } }], sections);
    expect(draftCount(draft)).toBe(1);
    expect(draftRowMarks(sections, draft).get(SECTION_ROW.welcome)).toEqual({ deleted: true });
    const input = toSaveInput(sections, draft)!;
    expect(input.groups).toEqual([
      {
        groupId: 'g1',
        fields: [],
        remove: { itemId: SECTION_ROW.welcome, baseFields: expect.objectContaining({ ACTIVITYTITLE: 'Welcome', SECTION: 'none' }) },
      },
    ]);
    expect(input.deletes).toEqual([]);
    expect(SaveDraftInputSchema.safeParse(input).success).toBe(true);
    expect(draftCount(undoDraft(sections, draft))).toBe(0);

    const renamed = changed(SECTION_ROW.welcome, { title: 'Greeting', titleText: 'Greeting' }, sections);
    expect(draftConflicts(renamed, rebaseDraft(renamed, draft))).toEqual([expect.objectContaining({ kind: 'changed', itemId: SECTION_ROW.welcome })]);

    const taken = takeAnswer(sections, draft, reply({ status: 'saved', items: [{ target: { kind: 'group', groupId: 'g1' }, state: 'stored' }] }));
    expect(taken.plan.activities.some((a) => a.id === SECTION_ROW.welcome)).toBe(false);
    expect(draftCount(taken.draft)).toBe(0);
  });

  it('asks about a cell a section change writes, and keeps or leaves the whole change', () => {
    const theirs = changed(STEADFAST, { durationMinutes: 12 }, sections);
    const draft = rebaseDraft(theirs, make([cells([STEADFAST, '8'])], sections));
    const [asked] = draftConflicts(theirs, draft);
    expect(asked).toMatchObject({ kind: 'value', target: { kind: 'group', groupId: 'g1' }, yours: '8', theirs: '12' });
    expect(toSaveInput(theirs, resolveConflict(theirs, draft, asked, 'mine'))!.groups[0].fields[0].baseValue).toBe('12');
    expect(draftCount(resolveConflict(theirs, draft, asked, 'theirs'))).toBe(0);
  });

  it('marks a new heading that is made but not yet in its place', () => {
    const error = 'Saved, but not yet in its place.';
    const taken = takeAnswer(
      sections,
      make([newHeading], sections),
      reply({ status: 'partial', newIds: { g1: 900 }, items: [{ target: { kind: 'group', groupId: 'g1' }, state: 'not-stored', error }] }),
    );
    expect(draftRowMarks(taken.plan, taken.draft).get(900)?.notSaved).toBe(error);
  });
});
