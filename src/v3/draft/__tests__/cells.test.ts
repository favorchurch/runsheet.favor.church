import type { ServicePlan } from '@/lib/v3/plan/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { applyDraft, createDraft, draftCount, draftPlan, redoDraft, undoDraft, type DraftWrite, type RunsheetDraft } from '../model';

/* Issue 671: many cells of many activities as one change, `cells`, and one step of Undo. */

const NOTES = Array.from({ length: 10 }, (_, i) => 'NOTE' + i);

/** A runsheet of `count` rows with words in ten team-note columns. */
function wide(count: number): ServicePlan {
  const plan = fixturePlan({ canEdit: true });
  return {
    ...plan,
    columns: NOTES.map((key) => ({ key, name: key, kind: 'richText' as const })),
    activities: Array.from({ length: count }, (_, i) => ({
      ...plan.activities[0],
      id: i + 1,
      order: i,
      people: [],
      detail: '',
      teamNotes: NOTES.map((key) => ({ key, label: key, value: 'words ' + i })),
      fields: {},
    })),
  };
}

const emptied = (plan: ServicePlan): DraftWrite[] => plan.activities.flatMap((row) => NOTES.map((field) => ({ id: row.id, field, value: '' })));
const notes = (plan: ServicePlan, draft: RunsheetDraft) => draftPlan(plan, draft).activities.map((row) => row.teamNotes.map((note) => note.value));

/** The best of five clears and undos of every cell of a runsheet, in milliseconds. */
function timed(rows: number): number {
  const plan = wide(rows);
  const writes = emptied(plan);
  let best = Infinity;
  for (let run = 0; run < 5; run += 1) {
    const from = performance.now();
    undoDraft(plan, applyDraft(plan, createDraft(plan, 'key'), { kind: 'cells', writes }, { step: 'block' }));
    best = Math.min(best, performance.now() - from);
  }
  return best;
}

it('clears and undoes 200 rows by 10 columns in one step, without growing with the square of the cells', () => {
  const plan = wide(200);
  const start = createDraft(plan, 'key');
  const cleared = applyDraft(plan, start, { kind: 'cells', writes: emptied(plan) }, { step: 'block' });
  expect(draftCount(cleared)).toBe(2000);
  expect(cleared.past).toHaveLength(1);
  const back = undoDraft(plan, cleared);
  expect(draftCount(back)).toBe(0);
  expect(notes(plan, back)).toEqual(notes(plan, start));
  expect(notes(plan, redoDraft(plan, back))).toEqual(notes(plan, cleared));

  const small = timed(200);
  const large = timed(800);
  process.stdout.write(`cells: clear and undo of 200 rows x 10 columns took ${small.toFixed(1)} ms, of 800 rows x 10 columns ${large.toFixed(1)} ms\n`);
  // Four times the cells: about four times as long when each is taken once, sixteen when each pays for all of them.
  expect(large / small).toBeLessThan(10);
});

it('takes every kind of write in order: stored cells, new rows, a value put back, and a deleted row left alone', () => {
  const plan = wide(3);
  const added = applyDraft(plan, createDraft(plan, 'key'), { kind: 'add', after: 3, values: { ACTIVITYTITLE: 'New', NOTE0: 'typed' } });
  const deleted = applyDraft(plan, added, { kind: 'delete', id: 2 });
  const next = applyDraft(plan, deleted, {
    kind: 'cells',
    writes: [
      { id: 1, field: 'NOTE0', value: 'changed' },
      { id: 1, field: 'NOTE1', value: 'changed' },
      { id: 1, field: 'NOTE1', value: 'words 0' },
      { id: 2, field: 'NOTE0', value: 'never' },
      { id: -1, field: 'NOTE0', value: '' },
      { id: -9, field: 'NOTE0', value: 'no such row' },
    ],
  });
  expect(Object.values(next.edits.cells).map((cell) => [cell.itemId, cell.field, cell.value])).toEqual([[1, 'NOTE0', 'changed']]);
  expect(next.edits.added[-1].NOTE0).toBe('');
  expect(next.past).toHaveLength(deleted.past.length + 1);
  // The edits stepped from are untouched.
  expect(deleted.edits.cells).toEqual({});
  expect(deleted.edits.added[-1].NOTE0).toBe('typed');
});

it('is no step when nothing would change', () => {
  const plan = wide(3);
  const start = createDraft(plan, 'key');
  expect(applyDraft(plan, start, { kind: 'cells', writes: [] })).toBe(start);
  expect(applyDraft(plan, start, { kind: 'cells', writes: [{ id: 1, field: 'NOTE0', value: 'words 0' }] })).toBe(start);
});
