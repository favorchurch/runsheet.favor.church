import { DURATION_FIELD_KEY } from '@/lib/v3/plan/types';
import { sectionPlan, SECTION_ROW } from '@/v3/sections/fixtures/rows';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import {
  createDraft,
  describeDraft,
  draftPlan,
  isDraftEmpty,
  mergeLateChanges,
  mergeStoredDraft,
  orderAfterMoves,
  pendingCount,
  recordField,
  recordMove,
  untouchedLeftovers,
} from '../draft';
import { createDraftSync } from '../draftSync';

const MARA = { personId: 4021, campus: 'MNL' };
const plan = fixturePlan({ canEdit: true, entitled: true });
const order = plan.activities.map((a) => a.id);
const fresh = () => createDraft(MARA, plan.channelId, plan);

describe('offline draft', () => {
  it('keeps the value the server held when a field was first typed, through later typing', () => {
    let draft = recordField(fresh(), { itemId: ACT.sermon, field: 'LIGHTING', value: 'Preach look, haze', loaded: 'Preach look' });
    draft = recordField(draft, { itemId: ACT.sermon, field: 'LIGHTING', value: 'Preach look, haze off', loaded: 'Preach look, haze' });
    expect(draft.fields).toHaveLength(1);
    expect(draft.fields[0]).toMatchObject({ base: 'Preach look', value: 'Preach look, haze off', key: `${ACT.sermon}|LIGHTING` });
    expect(draft.fields[0].opId.length).toBeLessThanOrEqual(64);
  });

  it('forgets a field typed back to where it started', () => {
    let draft = recordField(fresh(), { itemId: ACT.sermon, field: DURATION_FIELD_KEY, value: '46', loaded: '45' });
    draft = recordField(draft, { itemId: ACT.sermon, field: DURATION_FIELD_KEY, value: '45', loaded: '46' });
    expect(draft.fields).toEqual([]);
    expect(isDraftEmpty(draft)).toBe(true);
    // Typing the start value into an untouched field records nothing.
    const same = fresh();
    expect(recordField(same, { itemId: 1, field: 'AUDIO', value: 'x', loaded: 'x' })).toBe(same);
  });

  it('after a failed send, keeps an undone field and move so Rock is set back too', () => {
    let draft = recordField(fresh(), { itemId: ACT.sermon, field: 'LIGHTING', value: 'B', loaded: 'A' });
    draft = recordMove(draft, ACT.mc2, 'down', order);
    // The send failed: Rock may already hold B and the move.
    draft = { ...draft, status: 'failed', failedStage: 'sync' };
    draft = recordField(draft, { itemId: ACT.sermon, field: 'LIGHTING', value: 'A', loaded: 'B' });
    draft = recordMove(draft, ACT.mc2, 'up', orderAfterMoves(order, draft.moves));
    expect(draft.fields).toEqual([expect.objectContaining({ field: 'LIGHTING', base: 'A', value: 'A' })]);
    expect(draft.moves.map((m) => [m.itemId, m.direction])).toEqual([
      [ACT.mc2, 'down'],
      [ACT.mc2, 'up'],
    ]);
    // The order shown is back where it started, and the undo goes out against the moved order.
    expect(orderAfterMoves(order, draft.moves)).toEqual(order);
    expect(draft.moves[1].baseAfterItemId).toBe(ACT.justAMinute);
    expect(isDraftEmpty(draft)).toBe(false);
  });

  it('records a move with the activity that was above it, and folds a move straight back', () => {
    let draft = recordMove(fresh(), ACT.mc2, 'down', order);
    expect(draft.moves).toEqual([expect.objectContaining({ itemId: ACT.mc2, direction: 'down', baseAfterItemId: ACT.slowSongs })]);
    const moved = orderAfterMoves(order, draft.moves);
    expect(moved.indexOf(ACT.mc2)).toBe(order.indexOf(ACT.justAMinute));
    draft = recordMove(draft, ACT.mc2, 'up', moved);
    expect(draft.moves).toEqual([]);
  });

  it('ignores a move past either end', () => {
    const draft = fresh();
    expect(recordMove(draft, order[0], 'up', order)).toBe(draft);
    expect(recordMove(draft, order[order.length - 1], 'down', order)).toBe(draft);
    expect(recordMove(draft, 99999, 'down', order)).toBe(draft);
  });

  it('shows the base plan with the moves applied and retimed', () => {
    const draft = recordMove(fresh(), ACT.justAMinute, 'up', order);
    const shown = draftPlan(draft);
    const ids = shown.activities.map((a) => a.id);
    expect(ids.indexOf(ACT.justAMinute)).toBe(order.indexOf(ACT.mc2));
    const jam = shown.activities.find((a) => a.id === ACT.justAMinute)!;
    const mc2Before = plan.activities.find((a) => a.id === ACT.mc2)!;
    expect(jam.plannedStartMinutes).toBe(mc2Before.plannedStartMinutes);
    expect('preacherNotes' in shown).toBe(false);
  });

  it('counts what waits: fields, moved activities and decisions', () => {
    let draft = recordField(fresh(), { itemId: ACT.sermon, field: 'LIGHTING', value: 'a', loaded: '' });
    draft = recordMove(draft, ACT.mc2, 'down', order);
    draft = recordMove(draft, ACT.mc2, 'down', orderAfterMoves(order, draft.moves));
    expect(pendingCount(draft)).toBe(2);
    expect(pendingCount(null)).toBe(0);
  });

  it('describes the changes as plain text for Copy my changes', () => {
    let draft = recordField(fresh(), {
      itemId: ACT.sermon,
      field: 'LIGHTING',
      value: '<p>Preach look, <strong>haze off</strong></p>',
      loaded: '',
    });
    draft = recordField(draft, { itemId: ACT.sermon, field: DURATION_FIELD_KEY, value: '46', loaded: '45' });
    draft = recordMove(draft, ACT.mc2, 'down', order);
    const text = describeDraft(draft, 'Sunday Service');
    expect(text.split('\n')).toEqual([
      'Offline changes to Sunday Service (3 not synced):',
      '- Sermon · Lighting: Preach look, haze off',
      '- Sermon · Duration: 46 min',
      '- MC2: moved, now after Just A Minute',
    ]);
  });
});

describe('changes made while a sync was on its way', () => {
  it('sends a field typed back to where it started back to that value', () => {
    const sent = recordField(fresh(), { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'X', loaded: 'Sermon' });
    const current = recordField(sent, { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon', loaded: 'X' });
    expect(current.fields).toEqual([]);
    const merged = mergeLateChanges(null, sent, current, MARA);
    expect(merged?.status).toBe('local');
    expect(merged?.fields).toEqual([expect.objectContaining({ field: 'ACTIVITYTITLE', base: 'X', value: 'Sermon' })]);
  });

  it('keeps a move undone and a new move made meanwhile, even when the count of moves is the same', () => {
    const sent = recordMove(fresh(), ACT.mc2, 'down', order);
    let current = recordMove(sent, ACT.mc2, 'up', orderAfterMoves(order, sent.moves));
    current = recordMove(current, ACT.fastSongs, 'down', order);
    expect(current.moves).toHaveLength(sent.moves.length);
    const merged = mergeLateChanges(null, sent, current, MARA)!;
    expect(merged.moves).toEqual([
      expect.objectContaining({ itemId: ACT.mc2, direction: 'up', baseAfterItemId: ACT.justAMinute }),
      expect.objectContaining({ itemId: ACT.fastSongs, direction: 'down' }),
    ]);
  });

  it('undoes two sent moves of the same activity, each against the order the one before leaves', () => {
    const [p, x, a] = order;
    let sent = recordMove(fresh(), a, 'up', order);
    sent = recordMove(sent, a, 'up', orderAfterMoves(order, sent.moves));
    expect(orderAfterMoves(order, sent.moves).slice(0, 3)).toEqual([a, p, x]);
    let current = recordMove(sent, a, 'down', orderAfterMoves(order, sent.moves));
    current = recordMove(current, a, 'down', orderAfterMoves(order, current.moves));
    expect(current.moves).toEqual([]);
    const merged = mergeLateChanges(null, sent, current, MARA)!;
    expect(merged.moves).toEqual([
      expect.objectContaining({ itemId: a, direction: 'down', baseAfterItemId: null }),
      expect.objectContaining({ itemId: a, direction: 'down', baseAfterItemId: p }),
    ]);
    expect(orderAfterMoves(orderAfterMoves(order, sent.moves), merged.moves)).toEqual(order);
  });

  it('bases a late edit to a field held back from the sync on the value Rock still holds', () => {
    const sent = recordField(fresh(), { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: '', loaded: 'Sermon' });
    const current = recordField(sent, { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon 2', loaded: '' });
    const merged = mergeLateChanges(null, sent, current, MARA)!;
    expect(merged.fields).toEqual([expect.objectContaining({ base: 'Sermon', value: 'Sermon 2' })]);
    // Typed back to where it started: nothing was sent, so nothing needs sending back.
    const back = recordField(sent, { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon', loaded: '' });
    expect(mergeLateChanges(null, sent, back, MARA)).toBeNull();
    // And the held-back value is handed back only while it is untouched.
    expect(untouchedLeftovers(sent.fields, sent, current)).toEqual([]);
    expect(untouchedLeftovers(sent.fields, sent, sent)).toEqual(sent.fields);
  });

  it('keeps a field typed after the send, based on the value that was sent', () => {
    const sent = recordField(fresh(), { itemId: ACT.sermon, field: 'LIGHTING', value: 'a', loaded: '' });
    const current = recordField(sent, { itemId: ACT.sermon, field: 'LIGHTING', value: 'ab', loaded: 'a' });
    const merged = mergeLateChanges(null, sent, current, MARA)!;
    expect(merged.fields).toEqual([expect.objectContaining({ base: 'a', value: 'ab' })]);
    expect(mergeLateChanges(null, sent, sent, MARA)).toBeNull();
  });

  it('lays changes typed before the device copy loaded on top of it', () => {
    const stored = recordField(fresh(), { itemId: ACT.sermon, field: 'LIGHTING', value: 'stored', loaded: 'base' });
    const typed = recordField(fresh(), { itemId: ACT.mc2, field: 'AUDIO', value: 'typed', loaded: '' });
    const merged = mergeStoredDraft(stored, typed);
    expect(merged.fields.map((f) => [f.field, f.value])).toEqual([
      ['LIGHTING', 'stored'],
      ['AUDIO', 'typed'],
    ]);
    expect(mergeStoredDraft(stored, null)).toBe(stored);
  });
});

describe('draft field engine', () => {
  it('reads every typed field as kept on this device, and reports each change', () => {
    const changes: unknown[] = [];
    const sync = createDraftSync({ start: fresh, onChange: (d) => changes.push(d) });
    const seen = jest.fn();
    sync.subscribe(seen);
    sync.edit(ACT.sermon, DURATION_FIELD_KEY, '46', '45');
    sync.edit(ACT.sermon, 'ACTIVITYTITLE', '', 'Sermon');
    const entries = [...sync.getSnapshot().entries.values()];
    expect(entries.map((e) => [e.field, e.state, e.base])).toEqual([
      [DURATION_FIELD_KEY, 'local', '45'],
      ['ACTIVITYTITLE', 'invalid', 'Sermon'],
    ]);
    expect(sync.getSnapshot().online).toBe(false);
    expect(changes).toHaveLength(2);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('keeps the value a field had as its last good one while what is typed fails a check', () => {
    const sync = createDraftSync({ start: fresh, onChange: () => undefined });
    sync.edit(ACT.sermon, DURATION_FIELD_KEY, 'abc', '45');
    expect(sync.getSnapshot().entries.get(`${ACT.sermon}|${DURATION_FIELD_KEY}`)).toMatchObject({ state: 'invalid', value: 'abc', lastValid: '45' });
    sync.edit(ACT.sermon, DURATION_FIELD_KEY, '50', '45');
    expect(sync.getSnapshot().entries.get(`${ACT.sermon}|${DURATION_FIELD_KEY}`)?.lastValid).toBeUndefined();
  });

  it('sends nothing and forgets nothing: retain, settle, retry and flush leave the draft alone', () => {
    const sync = createDraftSync({ start: fresh, onChange: () => undefined });
    sync.edit(ACT.sermon, DURATION_FIELD_KEY, '46', '45');
    sync.retain(new Set());
    // A reload that moved past the loaded value does not end an offline change: only a sync does.
    sync.settle(() => true);
    sync.retry();
    sync.flush();
    expect(sync.getDraft()?.fields).toHaveLength(1);
  });

  it('starts the next change on the plan as it is then, once every change was undone', () => {
    let base = plan;
    const sync = createDraftSync({ start: () => createDraft(MARA, plan.channelId, base), onChange: () => undefined });
    sync.edit(ACT.sermon, DURATION_FIELD_KEY, '46', '45');
    sync.edit(ACT.sermon, DURATION_FIELD_KEY, '45', '45');
    expect(sync.getDraft()).toBeNull();
    // Back online for a while: the plan moved on (an activity is gone) before the next offline change.
    base = { ...plan, activities: plan.activities.filter((a) => a.id !== ACT.sermon) };
    sync.edit(ACT.fastSongs, 'LIGHTING', 'Warm', '');
    expect(sync.getDraft()?.base.activities.map((a) => a.id)).toEqual(base.activities.map((a) => a.id));
  });

  it('keeps an emptied draft while a sync is on its way, so the undo is sent after it', () => {
    const sync = createDraftSync({ start: fresh, onChange: () => undefined, keepEmpty: () => true });
    sync.edit(ACT.sermon, DURATION_FIELD_KEY, '46', '45');
    sync.edit(ACT.sermon, DURATION_FIELD_KEY, '45', '45');
    expect(sync.getDraft()).not.toBeNull();
    expect(sync.getDraft() && isDraftEmpty(sync.getDraft()!)).toBe(true);
  });

  it('setDraft replaces the draft without reporting it as a change', () => {
    const onChange = jest.fn();
    const sync = createDraftSync({ start: fresh, onChange });
    sync.setDraft(recordField(fresh(), { itemId: 1, field: 'AUDIO', value: 'x', loaded: '' }));
    expect(sync.getSnapshot().entries.size).toBe(1);
    sync.setDraft(null);
    expect(sync.getSnapshot().entries.size).toBe(0);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('the planned end of a plan with sections (runsheet 255)', () => {
  // Each heading's set time is its own object, as a plan read from the server has them.
  const sections: ReturnType<typeof sectionPlan> = JSON.parse(JSON.stringify(sectionPlan('sections', { canEdit: true, startMinutes: 8 * 60 })));
  const ids = sections.activities.map((a) => a.id);
  const moved = (itemId: number, direction: 'up' | 'down') => draftPlan(recordMove(createDraft(MARA, sections.channelId, sections), itemId, direction, ids));

  it.each([
    ['out of a section with a set time', SECTION_ROW.theJoy, 'down', 10],
    ['into a section with a set time', ACT.mc1, 'up', -3],
  ] as const)('follows a row moved %s, as the rows do', (_what, itemId, direction, shift) => {
    const shown = moved(itemId, direction);
    const last = shown.activities[shown.activities.length - 1];
    expect(shown.plannedEndMinutes).toBe(sections.plannedEndMinutes + shift);
    expect(shown.plannedEndMinutes).toBe(last.plannedEndMinutes);
  });
});
